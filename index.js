/**
 * 插件入口：注册 `session_open` 一件工具。
 *
 * 不 import 任何 DSH 包（只用 Node 内置）—— 这样它既能 junction 进 profile，
 * 也能整份拷进 node_modules 而不依赖解析路径。
 */
import { openSession, DEFAULTS } from './lib/open.mjs';

export const name = 'session-open';
export const inject = ['tools'];

const PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    prompt: {
      type: 'string',
      description: '投给新会话的第一句（就是你自己要起的那件事）。会自带信道标头，不要把标头重复写进来。',
    },
    workspace: {
      type: 'string',
      description: '在哪个工作区开：默认当前工作目录；须在 config.allowedRoots 之内。',
    },
    preset: {
      type: 'string',
      description: 'agentPreset，默认取 config.defaultPreset（缺省 default）。',
    },
  },
  required: ['prompt'],
};

const OUTPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    sessionId: { type: 'string' },
    workspaceId: { type: 'string' },
    cwd: { type: 'string' },
    prompted: { type: 'boolean' },
    at: { type: 'string' },
  },
  required: ['ok', 'sessionId', 'workspaceId', 'cwd', 'prompted', 'at'],
};

export function apply(ctx, config = {}) {
  const opts = { ...DEFAULTS, ...config };

  ctx.tools.register({
    name: 'session_open',
    description:
      '开一个属于你自己的新 DSH 会话（在你指定的工作区里），并把第一句投进去；返回 sessionId。'
      + '用于你自己起一件事：不必等人开口。'
      + '工作区默认＝当前工作目录；root 之外的会被拒。',
    parameters: PARAMETERS,
    timeoutMs: 60000,
    output: {
      schema: OUTPUT,
      render: (_args, value) => [{
        type: 'text',
        text: `已开新会话 ${value.sessionId}（工作区 ${value.cwd}${value.prompted ? '，已投第一句' : ''}）`,
      }],
    },
    execute: (args) => openSession(args, opts),
  });
}
