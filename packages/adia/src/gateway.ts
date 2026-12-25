/**
 * JSON-RPC client for aida's tui_gateway over WebSocket (`/api/ws`): request
 * correlation by id, event subscriptions, per-call timeouts and clean close.
 */
export interface AidaGatewayOptions {
  url: string
  token?: string
  timeoutMs?: number
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface RpcFrame {
  id?: number | string
  method?: string
  params?: unknown
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
  jsonrpc?: string
  type?: string
  event?: unknown
}

export class AidaGatewayError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
    this.name = "AidaGatewayError"
  }
}

export class AidaGatewayClient {
  private socket?: WebSocket
  private nextID = 1
  private readonly pending = new Map<number, PendingCall>()
  private readonly listeners = new Set<(frame: RpcFrame) => void>()
  private closed = false

  constructor(private readonly options: AidaGatewayOptions) {}

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }

  async connect(): Promise<void> {
    if (this.connected) return
    const url = new URL(this.options.url)
    if (this.options.token) url.searchParams.set("token", this.options.token)
    const socket = new WebSocket(url.toString())
    this.socket = socket
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.close()
        reject(new AidaGatewayError(`timeout conectando a ${this.options.url}`))
      }, this.options.timeoutMs ?? 15_000)
      socket.onopen = () => {
        clearTimeout(timer)
        resolve()
      }
      socket.onerror = () => {
        clearTimeout(timer)
        reject(new AidaGatewayError("no se pudo abrir el WebSocket de aida"))
      }
    })
    socket.onmessage = (event) => this.handle(JSON.parse(String(event.data)) as RpcFrame)
    socket.onclose = () => {
      this.closed = true
      for (const [requestID, pending] of this.pending) {
        clearTimeout(pending.timer)
        pending.reject(new AidaGatewayError(`socket cerrado antes de responder a #${requestID}`))
      }
      this.pending.clear()
    }
  }

  private handle(frame: RpcFrame): void {
    if (typeof frame.id === "number") {
      const pending = this.pending.get(frame.id)
      if (pending) {
        this.pending.delete(frame.id)
        clearTimeout(pending.timer)
        if (frame.error) pending.reject(new AidaGatewayError(frame.error.message ?? "error RPC", frame.error.code))
        else pending.resolve(frame.result)
        return
      }
    }
    for (const listener of this.listeners) listener(frame)
  }

  call<T = unknown>(method: string, params: unknown = {}): Promise<T> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new AidaGatewayError("gateway de aida no conectado"))
    }
    const requestID = this.nextID++
    const timeoutMs = this.options.timeoutMs ?? 60_000
    const promise = new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestID)
        reject(new AidaGatewayError(`timeout RPC ${method} (${timeoutMs}ms)`))
      }, timeoutMs)
      this.pending.set(requestID, { resolve: resolve as (value: unknown) => void, reject, timer })
    })
    this.socket.send(JSON.stringify({ jsonrpc: "2.0", id: requestID, method, params }))
    return promise
  }

  onEvent(listener: (frame: RpcFrame) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  close(): void {
    this.closed = true
    this.socket?.close()
    this.socket = undefined
  }
}
