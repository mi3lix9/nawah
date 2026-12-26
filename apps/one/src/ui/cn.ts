import { clsx, type ClassValue } from "clsx"
import { merge } from "../styles/merge.ts"

/** Joins classes; a later Tailwind class wins over an earlier one. */
export const cn = (...inputs: ReadonlyArray<ClassValue>) => merge(clsx(inputs))
