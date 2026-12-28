import { Type } from "typebox";
import { apiKeySecretRef, url } from "../../../crds/fields";
import { at, bearer, defineApp, number } from "./app";

export const mealie = defineApp({
  options: Type.Object(
    { url, apiKeySecretRef },
    { description: "Recipes, users, categories and tags." },
  ),
  labels: ["Recipes", "Users", "Categories", "Tags"],
  async read({ url }, { key }, request) {
    const stats = await request(
      at(url, "/api/households/statistics"),
      bearer(key),
    );
    return [
      stats.totalRecipes,
      stats.totalUsers,
      stats.totalCategories,
      stats.totalTags,
    ].map(number);
  },
});
