import { Test, TestingModule } from '@nestjs/testing';
import { ChatOllama } from '@langchain/ollama';
import { AIMessageChunk } from '@langchain/core/messages';
import { afterEach, vi } from 'vitest';
import { ChainsService } from './chains.service.js';

describe('ChainsService', () => {
  let service: ChainsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ChainsService],
    }).compile();

    service = module.get<ChainsService>(ChainsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes the original article and analysis into polishing without changing the response', async () => {
    const article = '第一段：需要润色的文章。\n第二段：包含 {article} 和 "引号"。';
    const issues = '措辞需要更流畅。';
    const polished = '润色后的文章。';
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValueOnce(new AIMessageChunk(issues))
      .mockResolvedValueOnce(new AIMessageChunk(polished));

    await expect(service.polishArticle(article)).resolves.toEqual({
      original: article,
      polished,
    });

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke.mock.calls[0][0]).toMatchObject({
      messages: [
        { content: '你是专业编辑，只输出问题列表，不要其他内容。' },
        { content: `分析这篇文章存在的问题：\n\n${article}` },
      ],
    });
    expect(invoke.mock.calls[1][0]).toMatchObject({
      messages: [
        { content: '你是专业编辑，根据问题列表润色原文，保持原意。' },
        { content: `原文：\n${article}\n\n问题：\n${issues}\n\n请输出润色后的文章：` },
      ],
    });
  });
});
