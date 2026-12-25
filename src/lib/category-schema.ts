import { z } from "zod";
import { CATEGORIES } from "./categories.ts";
import { categoryProblem, isSavableCategory } from "./category-support.ts";

/** A category the database can store today. Use on every path that saves an
 *  event's category; filters and searches keep the full list. */
export const savableCategory = z.enum(CATEGORIES).refine(
  (c) => isSavableCategory(c),
  (c) => ({ message: categoryProblem(c) ?? "Unsupported category." }),
);
