import { json, route } from "@/lib/api/route";
import type { ModelInfo } from "@/lib/chat/contract";
import { getFreeModels } from "@/lib/openrouter";

/** GET /api/models: the free models a person can choose instead of "auto". */
export const GET = route({ access: "person" }, async () => {
  const models: ModelInfo[] = (await getFreeModels()).map((model) => ({
    id: model.id,
    name: model.name,
    vision: model.vision,
    private: model.zdr,
  }));
  return json({ models });
});
