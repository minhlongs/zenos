'use client';

import {
  useFactoryEventsContext,
  FactoryEventsContextValue
} from '../context/FactoryEventsProvider';

export function useFactoryEvents(): FactoryEventsContextValue {
  return useFactoryEventsContext();
}
