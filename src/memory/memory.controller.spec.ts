import { Test, TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ChatOllama } from '@langchain/ollama';
import { AIMessageChunk } from '@langchain/core/messages';
import { IterableReadableStream } from '@langchain/core/utils/stream';
import request from 'supertest';
import { afterEach, vi } from 'vitest';
import { MemoryController } from './memory.controller.js';
import { MemoryService } from './memory.service.js';

function mockStream(...texts: string[]) {
  return vi.spyOn(ChatOllama.prototype, 'stream').mockImplementation(async () =>
    IterableReadableStream.fromAsyncGenerator((async function* () {
      for (const text of texts) yield new AIMessageChunk(text);
    })()),
  );
}

function readEvents(text: string): Array<{ text: string; sessionId: string; turns?: number }> {
  return text.trim().split('\n\n').map(event => JSON.parse(event.slice('data: '.length)));
}

describe('MemoryController', () => {
  let controller: MemoryController;
  let app: INestApplication;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MemoryController],
      providers: [MemoryService],
    }).compile();

    controller = module.get<MemoryController>(MemoryController);
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('generates an ID, reuses history, and preserves history/list/clear responses', async () => {
    const invoke = vi.spyOn(ChatOllama.prototype, 'invoke')
      .mockResolvedValueOnce(new AIMessageChunk('你好，小明'))
      .mockImplementationOnce(async history => {
        expect(history).toMatchObject([
          { content: expect.any(String) },
          { content: '我叫小明' },
          { content: '你好，小明' },
          { content: '我叫什么？' },
        ]);
        return new AIMessageChunk('你叫小明');
      });
    const first = await request(app.getHttpServer()).post('/memory/chat')
      .send({ message: '我叫小明' }).expect(201);
    const { sessionId } = first.body;
    expect(sessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first.body).toEqual({ sessionId, message: '我叫小明', reply: '你好，小明', turns: 1 });

    await request(app.getHttpServer()).post('/memory/chat')
      .send({ sessionId, message: '我叫什么？' }).expect(201)
      .expect({ sessionId, message: '我叫什么？', reply: '你叫小明', turns: 2 });
    await request(app.getHttpServer()).get(`/memory/history/${sessionId}`).expect(200)
      .expect({ sessionId, exists: true, turns: 2, messages: [
        { index: 1, role: 'user', content: '我叫小明' },
        { index: 2, role: 'assistant', content: '你好，小明' },
        { index: 3, role: 'user', content: '我叫什么？' },
        { index: 4, role: 'assistant', content: '你叫小明' },
      ] });
    await request(app.getHttpServer()).get('/memory/sessions').expect(200)
      .expect({ total: 1, sessions: [{ sessionId, turns: 2 }] });
    await request(app.getHttpServer()).delete(`/memory/session/${sessionId}`).expect(200)
      .expect({ sessionId, cleared: true, message: '会话已清空' });
    await request(app.getHttpServer()).get(`/memory/history/${sessionId}`).expect(200)
      .expect({ sessionId, exists: true, messages: [], turns: 0 });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('isolates separate requests without IDs and preserves caller-provided IDs', async () => {
    vi.spyOn(ChatOllama.prototype, 'invoke').mockImplementation(async history => {
      expect(history).toHaveLength(2);
      return new AIMessageChunk('收到');
    });
    const first = await request(app.getHttpServer()).post('/memory/chat')
      .send({ message: '第一段对话' }).expect(201);
    const second = await request(app.getHttpServer()).post('/memory/chat')
      .send({ message: '另一段对话' }).expect(201);
    expect(second.body.sessionId).not.toBe(first.body.sessionId);
    await request(app.getHttpServer()).post('/memory/chat')
      .send({ sessionId: 'existing-client-id', message: '客户端指定 ID' }).expect(201)
      .expect({ sessionId: 'existing-client-id', message: '客户端指定 ID', reply: '收到', turns: 1 });
    const sessions = await request(app.getHttpServer()).get('/memory/sessions').expect(200);
    expect(sessions.body.total).toBe(3);
    expect(sessions.body.sessions.every((item: { sessionId: string }) => typeof item.sessionId === 'string')).toBe(true);
  });

  it('returns a generated ID in every SSE event and shares history with REST', async () => {
    const stream = mockStream('你好', '小明');
    const first = await request(app.getHttpServer()).post('/memory/chat-stream')
      .send({ message: '我叫小明' }).expect(201).expect('Content-Type', /text\/event-stream/);
    const events = readEvents(first.text);
    const sessionId = events[0].sessionId;
    expect(sessionId).toEqual(expect.any(String));
    expect(events).toEqual([
      { text: '你好', sessionId },
      { text: '小明', sessionId },
      { text: '[DONE]', sessionId, turns: 1 },
    ]);
    vi.spyOn(ChatOllama.prototype, 'invoke').mockImplementationOnce(async history => {
      expect(history).toMatchObject([
        { content: expect.any(String) }, { content: '我叫小明' },
        { content: '你好小明' }, { content: '我叫什么？' },
      ]);
      return new AIMessageChunk('小明');
    });
    await request(app.getHttpServer()).post('/memory/chat')
      .send({ sessionId, message: '我叫什么？' }).expect(201)
      .expect({ sessionId, message: '我叫什么？', reply: '小明', turns: 2 });

    stream.mockImplementationOnce(async history => {
      expect(history).toMatchObject([
        { content: expect.any(String) }, { content: '我叫小明' },
        { content: '你好小明' }, { content: '我叫什么？' },
        { content: '小明' }, { content: '继续' },
      ]);
      return IterableReadableStream.fromAsyncGenerator((async function* () {
        yield new AIMessageChunk('继续对话');
      })());
    });
    const next = await request(app.getHttpServer()).post('/memory/chat-stream')
      .send({ sessionId, message: '继续' }).expect(201);
    expect(readEvents(next.text)).toEqual([
      { text: '继续对话', sessionId }, { text: '[DONE]', sessionId, turns: 3 },
    ]);
    const history = await request(app.getHttpServer()).get(`/memory/history/${sessionId}`).expect(200);
    expect(history.body.messages).toHaveLength(6);
    expect(history.body.turns).toBe(3);
  });

  it('returns an ID on DONE even when the model produces no text', async () => {
    mockStream();
    const first = await request(app.getHttpServer()).post('/memory/chat-stream')
      .send({ message: '第一段对话' }).expect(201);
    const second = await request(app.getHttpServer()).post('/memory/chat-stream')
      .send({ message: '另一段对话' }).expect(201);
    const [done] = readEvents(first.text);
    expect(done).toEqual({ text: '[DONE]', sessionId: expect.any(String), turns: 1 });
    expect(readEvents(second.text)[0].sessionId).not.toBe(done.sessionId);
  });
});
