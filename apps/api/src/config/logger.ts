import { AsyncLocalStorage } from 'node:async_hooks'
import type { LoggerService, LogLevel } from '@nestjs/common'

/**
 * Correlation identifiers propagate through async calls without threading a
 * parameter through every function. Middleware seeds the value; the logger
 * reads it for every line it emits.
 */
const correlationContext = new AsyncLocalStorage<{ correlationId: string }>()

export const correlationStorage = correlationContext

export const runWithCorrelation = <T>(correlationId: string, callback: () => T): T =>
  correlationContext.run({ correlationId }, callback)

export type StructuredLogFields = Record<string, unknown>

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  verbose: 10,
  fatal: 60,
  debug: 20,
  log: 30,
  warn: 40,
  error: 50,
}

const PRIORITY_BY_NAME: Record<string, LogLevel> = {
  debug: 'debug',
  info: 'log',
  warn: 'warn',
  error: 'error',
  fatal: 'error',
}

export class StructuredLogger implements LoggerService {
  private readonly minimum = LEVEL_PRIORITY[PRIORITY_BY_NAME['info'] ?? 'log']

  constructor(private readonly configuredLevel: LogLevel = 'log') {
    this.minimum = LEVEL_PRIORITY[configuredLevel] ?? LEVEL_PRIORITY.log
  }

  private write(
    level: LogLevel,
    message: unknown,
    context: string,
    fields?: StructuredLogFields,
    stack?: string,
  ): void {
    if (LEVEL_PRIORITY[level] < this.minimum) return
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      logger: context,
      message: typeof message === 'string' ? message : JSON.stringify(message),
      correlationId: correlationContext.getStore()?.correlationId ?? null,
    }
    if (fields) entry.fields = fields
    if (stack) entry.stack = stack
    const line = JSON.stringify(entry)
    if (level === 'error' || level === 'warn') {
        console.error(line)
    } else {
        console.log(line)
    }
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('log', message, this.resolveContext(optionalParams), this.extractFields(optionalParams))
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write('error', message, this.resolveContext(optionalParams), this.extractFields(optionalParams))
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, this.resolveContext(optionalParams), this.extractFields(optionalParams))
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, this.resolveContext(optionalParams), this.extractFields(optionalParams))
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('verbose', message, this.resolveContext(optionalParams), this.extractFields(optionalParams))
  }

  private resolveContext(params: unknown[]): string {
    const context = params.find((param) => typeof param === 'string')
    return context ?? 'app'
  }

  private extractFields(params: unknown[]): StructuredLogFields | undefined {
    const object = params.find((param) => typeof param === 'object' && param !== null)
    return object as StructuredLogFields | undefined
  }
}

export const logLevels: Record<string, LogLevel> = {
  debug: 'debug',
  info: 'log',
  warn: 'warn',
  error: 'error',
}
