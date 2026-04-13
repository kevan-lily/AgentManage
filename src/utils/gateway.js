/**
 * OpenClaw Gateway WebSocket 客户端
 * 用于获取实时统计数据
 */

class GatewayClient {
  constructor(url = 'ws://127.0.0.1:18789') {
    this.url = url
    this.ws = null
    this.requestId = 0
    this.pendingRequests = new Map()
    this.connected = false
  }

  /**
   * 连接 Gateway
   */
  connect() {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve()
        return
      }

      this.ws = new WebSocket(this.url)

      this.ws.onopen = () => {
        this.connected = true
        resolve()
      }

      this.ws.onerror = (err) => {
        this.connected = false
        reject(new Error('WebSocket 连接失败'))
      }

      this.ws.onclose = () => {
        this.connected = false
      }

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          this.handleMessage(data)
        } catch (e) {
          console.error('Failed to parse message:', e)
        }
      }
    })
  }

  /**
   * 调用 Gateway 方法
   */
  async callMethod(method, params = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      await this.connect()
    }

    const id = ++this.requestId

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject })

      this.ws.send(JSON.stringify({
        type: 'request',
        id,
        method,
        params
      }))

      // 超时处理
      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id)
          reject(new Error('请求超时'))
        }
      }, 10000)
    })
  }

  /**
   * 处理响应消息
   */
  handleMessage(data) {
    if (data.type === 'response' && data.id) {
      const request = this.pendingRequests.get(data.id)
      if (request) {
        this.pendingRequests.delete(data.id)
        if (data.error) {
          request.reject(new Error(data.error))
        } else {
          request.resolve(data.result)
        }
      }
    }
  }

  /**
   * 关闭连接
   */
  close() {
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
    this.connected = false
  }
}

// 导出单例
export const gatewayClient = new GatewayClient()

export default GatewayClient
