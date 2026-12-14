import { Test, TestingModule } from '@nestjs/testing';
import { ChatOllama } from '@langchain/ollama';
import { AIMessageChunk } from '@langchain/core/messages';
import { afterEach, vi } from 'vitest';
import { AgentsService } from './agents.service.js';

describe('AgentsService', () => {
  let service: AgentsService;

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const module: TestingModule = await Test.createTestingModule({
      providers: [AgentsService],
    }).compile();

    service = module.get<AgentsService>(AgentsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns each tool result to the model with its original call ID', async () => {
    const response = new AIMessageChunk({
      content: '',
      tool_calls: [
        { name: 'check_product', args: { productName: 'iPhone 16' }, id: 'call-1' },
        { name: 'check_product', args: { productName: '不存在的商品' }, id: 'call-2' },
      ],
    });
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValueOnce(response)
      .mockImplementationOnce(async (messages) => {
        expect(messages).toMatchObject([
          { content: expect.any(String) },
          { content: '查询两个商品' },
          { tool_calls: response.tool_calls },
          { tool_call_id: 'call-1', content: expect.stringContaining('库存 50 件') },
          { tool_call_id: 'call-2', content: '商品「不存在的商品」不存在，请检查商品名称是否正确。' },
        ]);
        return new AIMessageChunk('查询完成');
      });

    await expect(service.runAgent('查询两个商品')).resolves.toEqual({
      userMessage: '查询两个商品',
      steps: [
        '[工具调用] check_product({"productName":"iPhone 16"})',
        expect.stringContaining('[工具结束] 商品「iPhone 16」有货'),
        '[工具调用] check_product({"productName":"不存在的商品"})',
        '[工具结束] 商品「不存在的商品」不存在，请检查商品名称是否正确。',
        '[最终回答] 查询完成',
      ],
      totalRounds: 2,
      answer: '查询完成',
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('returns an unknown-tool error with the matching call ID', async () => {
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValueOnce(new AIMessageChunk({
        content: '',
        tool_calls: [{ name: 'unknown_tool', args: {}, id: 'unknown-1' }],
      }))
      .mockImplementationOnce(async (messages) => {
        expect(messages).toMatchObject([
          { content: expect.any(String) },
          { content: '测试未知工具' },
          { tool_calls: [{ name: 'unknown_tool', id: 'unknown-1' }] },
          { tool_call_id: 'unknown-1', content: '工具 unknown_tool 不存在' },
        ]);
        return new AIMessageChunk('无法调用该工具');
      });

    await expect(service.runAgent('测试未知工具')).resolves.toEqual({
      userMessage: '测试未知工具',
      steps: [
        '[工具调用] unknown_tool({})',
        '工具 unknown_tool 不存在',
        '[最终回答] 无法调用该工具',
      ],
      totalRounds: 2,
      answer: '无法调用该工具',
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, ''])('rejects ID %s before executing the tool', async (id) => {
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValue(new AIMessageChunk({
        content: '',
        tool_calls: [{
          name: 'create_order',
          args: { productName: 'iPhone 16', quantity: 1, customerName: '测试用户' },
          id,
        }],
      }));

    await expect(service.runAgent('创建订单')).rejects.toThrow(
      '工具调用 create_order 缺少 id，无法关联执行结果',
    );
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('[工具执行]'));
  });

  it('stops after a direct answer without executing tools', async () => {
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValue(new AIMessageChunk('你好，请问需要什么帮助？'));

    await expect(service.runAgent('你好')).resolves.toEqual({
      userMessage: '你好',
      steps: ['[最终回答] 你好，请问需要什么帮助？'],
      totalRounds: 1,
      answer: '你好，请问需要什么帮助？',
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('[工具执行]'));
  });
});
