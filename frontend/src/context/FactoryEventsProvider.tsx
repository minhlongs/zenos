'use client';

import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { FACTORY_EVENTS_URL } from '../lib/zenos-config';
import { FactoryEvent, GoalLifecycleState } from '../types/factory';

export type RawFactoryEvent = {
  type: string;
  timestamp?: string;
  payload?: Record<string, unknown>;
  sessionId?: string;
};

type EventListener = (event: RawFactoryEvent) => void;

export interface FactoryEventsContextValue {
  connected: boolean;
  logs: string[];
  lastGoalState: { goalId: string; state: GoalLifecycleState } | null;
  circuitBreaker: boolean;
  clearLogs: () => void;
  subscribe: (listener: EventListener) => () => void;
}

const FactoryEventsContext = createContext<FactoryEventsContextValue | null>(null);

export function FactoryEventsProvider({ children }: { children: React.ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [lastGoalState, setLastGoalState] = useState<{ goalId: string; state: GoalLifecycleState } | null>(null);
  const [circuitBreaker, setCircuitBreaker] = useState(false);
  const listenersRef = useRef<Set<EventListener>>(new Set());
  const eventSourceRef = useRef<EventSource | null>(null);

  const subscribe = useCallback((listener: EventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (!active) return;
      const es = new EventSource(FACTORY_EVENTS_URL);
      eventSourceRef.current = es;

      es.onopen = () => {
        if (active) setConnected(true);
      };

      es.onmessage = (event) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(event.data) as RawFactoryEvent;
          if (parsed.type === 'cook_log' && typeof parsed.payload?.message === 'string') {
            const evt = parsed as unknown as FactoryEvent;
            setLogs((prev) => [...prev.slice(-99), `[${evt.timestamp}] ${evt.payload.message}`]);
          } else if (parsed.type === 'goal_state' && parsed.payload?.goalId && parsed.payload?.state) {
            setLastGoalState({
              goalId: String(parsed.payload.goalId),
              state: parsed.payload.state as GoalLifecycleState
            });
          } else if (parsed.type === 'circuit_breaker') {
            setCircuitBreaker(true);
          }
          listenersRef.current.forEach((fn) => fn(parsed));
        } catch {
          // Ignore unparseable SSE frames
        }
      };

      es.onerror = () => {
        if (!active) return;
        setConnected(false);
        es.close();
        reconnectTimer = setTimeout(connect, 3000);
      };
    }

    connect();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, []);

  return (
    <FactoryEventsContext.Provider
      value={{ connected, logs, lastGoalState, circuitBreaker, clearLogs, subscribe }}
    >
      {children}
    </FactoryEventsContext.Provider>
  );
}

export function useFactoryEventsContext(): FactoryEventsContextValue {
  const ctx = useContext(FactoryEventsContext);
  if (!ctx) {
    throw new Error('useFactoryEvents must be used within FactoryEventsProvider');
  }
  return ctx;
}
