-- Storage bucket policies for axiom-content
-- Create bucket `axiom-content` (private) in Supabase dashboard first.

insert into storage.buckets (id, name, public)
values ('axiom-content', 'axiom-content', false)
on conflict (id) do nothing;

-- Teachers/admins upload via service role or signed upload from API (recommended).
-- Students never list bucket; only signed download URLs from backend.
