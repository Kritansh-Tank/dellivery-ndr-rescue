import { redactObject } from './pii';

type LogLevel = 'info' | 'warn' | 'error';

export interface AppLogger {
  info(event: string, data?: Record<string, unknown>): void;
  warn(event: string, data?: Record<string, unknown>): void;
  error(event: string, data?: Record<string, unknown>): void;
}

export function createLogger(scope = 'dellivery-ndr', sink?: (line: string) => void): AppLogger {
  const emit = (level: LogLevel, event: string, data?: Record<string, unknown>) => {
    const record = {
      ts: new Date().toISOString(),
      level,
      scope,
      event,
      ...(data ? (redactObject(data) as Record<string, unknown>) : {}),
    };
    const line = JSON.stringify(record);
    if (sink) {
      sink(line);
      return;
    }
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    info: (event, data) => emit('info', event, data),
    warn: (event, data) => emit('warn', event, data),
    error: (event, data) => emit('error', event, data),
  };
}

