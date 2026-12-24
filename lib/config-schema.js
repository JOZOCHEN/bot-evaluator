// DSH-facing Config schema. Every field is `.volatile()` so a Settings save applies
// in place and the running service reads the new value on its next call.
import z from '@deepseek-ai/schemastery'
import { DEFAULT_REPORT_ROOT, DEFAULT_REVIEW_GLOBS } from './config.js'

export const Config = z.object({
  dsBotHome: z.string().default('').volatile(),
  excludedGroupIds: z.array(z.string()).default([]).volatile(),
  reportRoot: z.string().default(DEFAULT_REPORT_ROOT).volatile(),
  archiveLayout: z.union(['group-date', 'group', 'date']).default('group-date').volatile(),
  filePrefix: z.string().default('report').volatile(),
  reviewGlobs: z.array(z.string()).default(DEFAULT_REVIEW_GLOBS).volatile(),
  reviewGlobsByGroup: z.dict(z.array(z.string())).default({}).volatile(),
  fieldAliases: z.dict(z.string()).default({}).volatile(),
  defaultTaskLevel: z.union(['stage', 'group', 'work']).default('stage').volatile(),
  timeZone: z.string().default('Asia/Shanghai').volatile(),
  numberFormat: z.union(['thousands', 'plain', 'wan', 'km']).default('thousands').volatile(),
  showTokenInput: z.boolean().default(true).volatile(),
  showTokenOutput: z.boolean().default(true).volatile(),
  showTokenCacheRead: z.boolean().default(true).volatile(),
  showTokenCacheWrite: z.boolean().default(true).volatile(),
  showPurpose: z.boolean().default(false).volatile(),
  showSnapshot: z.boolean().default(true).volatile(),
  showStageSlices: z.boolean().default(true).volatile(),
  showDefects: z.boolean().default(true).volatile(),
  showTaskCompletion: z.boolean().default(true).volatile(),
  evaluatorBotId: z.string().default('').volatile(),
})
