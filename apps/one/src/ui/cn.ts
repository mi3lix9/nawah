import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

/** shadcn's `cn`: joins classes, a later Tailwind class wins over an earlier one. */
export const cn = (...inputs: ReadonlyArray<ClassValue>) => twMerge(clsx(inputs))
