import { ChatOllama } from '@langchain/ollama';
import { Injectable } from '@nestjs/common';
import { config } from '../config.js';
import { tool } from '@langchain/core/tools';
import z from 'zod/v3';
import { HumanMessage, ToolMessage } from '@langchain/core/messages';

@Injectable()
export class FunctionCallingService {
  // temperature 设为 0，保证工具调用参数输出格式稳定
  private llm = new ChatOllama({
    model: config.ollama.chatModel,
    baseUrl: config.ollama.baseUrl,
    temperature: 0,
    think: false
  })

  // ── 业务工具定义 ──────────────────────────────────────

  // 工具一：查询商品库存
  private checkInventoryTool = tool(
    async ({ productName }: { productName: string }) => {
      // 模拟数据库查询（实际项目可以注入 PrismaService 查真实数据库）
      const db: Record<string, { stock: number, price: number }> = {
        'iPhone 16': { stock: 50, price: 7999 },
        'MacBook Pro': { stock: 10, price: 15999 },
        'AirPods Pro': { stock: 200, price: 1799 },
      }
      
      const item = db[productName]
      if (!item) {
        return JSON.stringify({
          found: false,
          message: `未找到: ${productName}`
        })
      }
      return JSON.stringify({
        found: true,
        productName,
        stock: item.stock,
        price: item.price,
        status: item.stock > 0 ? '有货' : '缺货'
      })
    },
    {
      name: 'check_inventory',
      description: '查询商品库存和价格',
      schema: z.object({
        productName: z.string().describe('商品名称，例如 iPhone 16')
      })
    }
  )

  // 工具二：创建订单
  private createOrderTool = tool(
    async ({ productName, quantity, customerName }: {
      productName: string; quantity: number; customerName: string;
    }) => {
      const orderId = `ORD-${Date.now()}`
      return JSON.stringify({
        success: true,
        orderId,
        productName,
        quantity,
        customerName, createAt: new Date().toISOString()
      })
    },
    {
      name: 'create_order',
      description: '为客户创建购买订单',
      schema: z.object({
        productName: z.string().describe('商品名称'),
        quantity: z.number().describe('购买数量'),
        customerName: z.string().describe('客户姓名')
      })
    }
  )

  // 工具三：查询订单状态
  private checkOrderTool = tool(
    ({ orderId }: { orderId: string }) => {
      const statuses = ['待支付', '已支付', '已发货', '已完成', '备货中']
      return JSON.stringify({
        orderId,
        status: statuses[Math.floor(Math.random() * statuses.length)],
        updatedAt: new Date().toISOString()
      })
    },
    {
      name: 'check_order',
      description: '查询订单状态',
      schema: z.object({
        orderId: z.string().describe('订单号，格式 ORD-XXXXXX')
      })
    }
  )

  // Function calling 核心逻辑
  async runFunctionCalling(userMessage: string) {
    const tools = [this.checkInventoryTool, this.createOrderTool, this.checkOrderTool]
    const toolMap: Record<string, any> = {
      check_inventory: this.checkInventoryTool,
      create_order: this.createOrderTool,
      check_order: this.checkOrderTool,
    }

    const llmWithTools = this.llm.bindTools(tools)
    const messages: any[] = [new HumanMessage(userMessage)]
    const toolCalLog: any[] = []

    for (let i = 0; i < 5; i++) {
      const response = await llmWithTools.invoke(messages)
      messages.push(response)

      if (!response.tool_calls?.length) break

      for (const toolCall of response.tool_calls) {
        const toolFn = toolMap[toolCall.name]
        if (!toolFn) continue

        const result = await toolFn.invoke(toolCall.args)
        toolCalLog.push({
          tool: toolCall.name,
          args: toolCall.args,
          result: JSON.parse(result),
        })

        messages.push(new ToolMessage({ content: result, tool_call_id: toolCall.id!, name: toolCall.name }))
      }
    }

    const lastMsg = [...messages].reverse().find(msg => msg.constructor.name === 'AIMessage')

    return {
      finalAnswer: lastMsg?.content,
      toolCalls: toolCalLog,
      userMessage
    }
  }
}
