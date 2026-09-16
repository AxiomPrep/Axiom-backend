import { requireProfile } from "@/lib/auth";
import { getSetting } from "@/lib/product";
import { handleError, json } from "@/lib/http";

export async function GET() {
  try {
    await requireProfile();
    const raw = await getSetting<string>("discord_invite_url", "https://discord.gg/axiom");
    const discord_invite_url =
      typeof raw === "string" ? raw.replace(/^"|"$/g, "") : "https://discord.gg/axiom";

    return json({
      title: "Axiom Community",
      description: "Doubt-solving, peer interaction, and direct mentorship on Discord.",
      discord_invite_url,
    });
  } catch (err) {
    return handleError(err);
  }
}
