import AsyncStorage from '@react-native-async-storage/async-storage';
import { WheelPersistedState, WheelPickRecord } from '../types';

const WHEEL_STORAGE_KEY = '@ec_treasury_wheel_state_v1';

export const MAX_WHEEL_HISTORY = 100;

export const INITIAL_WHEEL_STATE: WheelPersistedState = {
  removeAfterPick: true,
  excludedStudentIds: [],
  removedStudentIds: [],
  history: [],
};

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

function sanitizeHistory(value: unknown): WheelPickRecord[] {
  if (!Array.isArray(value)) return [];
  const result: WheelPickRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<WheelPickRecord>;
    if (
      typeof record.id === 'string' &&
      record.id.length > 0 &&
      typeof record.studentId === 'string' &&
      record.studentId.length > 0 &&
      typeof record.studentName === 'string' &&
      typeof record.pickedAt === 'string'
    ) {
      result.push({
        id: record.id,
        studentId: record.studentId,
        studentName: record.studentName,
        rollNumber: typeof record.rollNumber === 'string' ? record.rollNumber : undefined,
        pickedAt: record.pickedAt,
      });
    }
    if (result.length >= MAX_WHEEL_HISTORY) break;
  }
  return result;
}

function sanitizeWheelState(raw: unknown): WheelPersistedState {
  if (!raw || typeof raw !== 'object') {
    return INITIAL_WHEEL_STATE;
  }
  const parsed = raw as Partial<WheelPersistedState>;
  return {
    removeAfterPick:
      typeof parsed.removeAfterPick === 'boolean' ? parsed.removeAfterPick : true,
    excludedStudentIds: sanitizeStringArray(parsed.excludedStudentIds),
    removedStudentIds: sanitizeStringArray(parsed.removedStudentIds),
    history: sanitizeHistory(parsed.history),
  };
}

/**
 * Loads the local-only spin wheel session state and pick history from AsyncStorage.
 */
export async function loadWheelState(): Promise<WheelPersistedState> {
  try {
    const raw = await AsyncStorage.getItem(WHEEL_STORAGE_KEY);
    if (!raw) {
      return INITIAL_WHEEL_STATE;
    }
    const parsed = JSON.parse(raw);
    return sanitizeWheelState(parsed);
  } catch (error) {
    console.error('Failed to load spin wheel state from AsyncStorage:', error);
    return INITIAL_WHEEL_STATE;
  }
}

/**
 * Persists the local-only spin wheel session state and pick history to AsyncStorage.
 */
export async function saveWheelState(state: WheelPersistedState): Promise<void> {
  try {
    const sanitized = sanitizeWheelState(state);
    await AsyncStorage.setItem(WHEEL_STORAGE_KEY, JSON.stringify(sanitized));
  } catch (error) {
    console.error('Failed to save spin wheel state to AsyncStorage:', error);
  }
}
