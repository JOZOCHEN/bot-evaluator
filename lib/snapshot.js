// Bot configuration snapshots (D42). Instructions are kept as hash + short summary;
// no credential, message or memory content is included.
import { SNAPSHOT_SCHEMA } from './config.js'
import { hashText, limitText } from './util.js'
import { roomsOfBot } from './state.js'

export function buildSnapshot({ stateIndex, evaluatorBotId, generatedAt = Date.now() }) {
  const bots = [...stateIndex.bots.values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(bot => {
      const instructions = typeof bot.instructions === 'string' ? bot.instructions : ''
      return {
        botId: bot.id,
        name: bot.name,
        role: bot.role,
        model: bot.model ?? null,
        effort: bot.effort ?? null,
        modelInherited: bot.model === undefined,
        effortInherited: bot.effort === undefined,
        agentPreset: bot.agentPreset ?? null,
        instructions: {
          method: 'sha256+summary',
          sha256: hashText(instructions),
          chars: instructions.length,
          summary: limitText(instructions, 160),
        },
        capabilities: [...bot.capabilities],
        packs: [...bot.packs],
        groups: roomsOfBot(stateIndex, bot.id).map(room => ({ id: room.id, name: room.name })),
        isEvaluator: typeof evaluatorBotId === 'string' && evaluatorBotId !== '' && bot.id === evaluatorBotId,
      }
    })
  return {
    schema: SNAPSHOT_SCHEMA,
    generatedAt,
    evaluatorBotId: evaluatorBotId || null,
    bots,
    note: '指令采用 SHA-256 + 截断摘要；不包含凭据、密钥、消息或记忆内容；更早历史不追溯。',
  }
}
