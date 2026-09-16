-- Indexed curriculum notes for doubt search
-- On Supabase, vector lives in schema `extensions`

create extension if not exists vector with schema extensions;

create table if not exists public.rag_documents (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('content', 'question', 'admin_upload')),
  source_id uuid,
  subject_id uuid references public.subjects (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  title text not null,
  storage_path text,
  status text not null default 'pending' check (status in ('pending', 'indexed', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rag_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.rag_documents (id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  embedding extensions.vector(1024),
  metadata jsonb not null default '{}'::jsonb,
  unique (document_id, chunk_index)
);

create table if not exists public.rag_queries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  query text not null,
  subject_id uuid references public.subjects (id) on delete set null,
  chapter_id uuid references public.chapters (id) on delete set null,
  answer text,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_rag_documents_source on public.rag_documents (source_type, source_id);
create index if not exists idx_rag_documents_status on public.rag_documents (status);
create index if not exists idx_rag_chunks_document on public.rag_chunks (document_id);
create index if not exists idx_rag_queries_user on public.rag_queries (user_id);

-- IVFFlat index (safe to skip if empty / ops not visible yet)
do $$
begin
  perform set_config('search_path', 'public, extensions', true);
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'idx_rag_chunks_embedding' and n.nspname = 'public'
  ) then
    execute $idx$
      create index idx_rag_chunks_embedding on public.rag_chunks
        using ivfflat (embedding vector_cosine_ops) with (lists = 100)
    $idx$;
  end if;
exception
  when others then
    raise notice 'Skipping ivfflat index: %', sqlerrm;
end $$;

drop trigger if exists rag_documents_updated on public.rag_documents;
create trigger rag_documents_updated before update on public.rag_documents
  for each row execute function public.set_updated_at();

-- Vector similarity search (service role / RPC only)
create or replace function public.match_rag_chunks(
  query_embedding extensions.vector(1024),
  match_count integer default 5,
  filter_subject_id uuid default null,
  filter_chapter_id uuid default null
)
returns table (
  id uuid,
  document_id uuid,
  content text,
  metadata jsonb,
  similarity float
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    c.id,
    c.document_id,
    c.content,
    c.metadata,
    1 - (c.embedding <=> query_embedding) as similarity
  from public.rag_chunks c
  join public.rag_documents d on d.id = c.document_id
  where d.status = 'indexed'
    and c.embedding is not null
    and (filter_subject_id is null or d.subject_id = filter_subject_id)
    and (filter_chapter_id is null or d.chapter_id = filter_chapter_id)
  order by c.embedding <=> query_embedding
  limit greatest(match_count, 1);
$$;

-- RLS
alter table public.rag_documents enable row level security;
alter table public.rag_chunks enable row level security;
alter table public.rag_queries enable row level security;

drop policy if exists rag_documents_admin on public.rag_documents;
create policy rag_documents_admin on public.rag_documents
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists rag_chunks_admin on public.rag_chunks;
create policy rag_chunks_admin on public.rag_chunks
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists rag_queries_own on public.rag_queries;
create policy rag_queries_own on public.rag_queries
  for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists rag_queries_insert_own on public.rag_queries;
create policy rag_queries_insert_own on public.rag_queries
  for insert with check (user_id = auth.uid());
