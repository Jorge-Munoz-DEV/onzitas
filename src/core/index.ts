/**
 * Pure domain layer (`src/core/`).
 * Must never import framework, UI, or infrastructure packages.
 */
export interface EntityRef {
  readonly id: number;
  readonly uuid: string;
}

export {
  DEFAULT_PRIVATE_PATH,
  isPrivatePath,
  LOGIN_PATH,
  PRIVATE_ROUTE_PREFIXES,
  resolveAuthRedirect,
  sanitizeNextPath,
  type AuthGuardInput,
} from './auth/route-guard';

export { type Clock } from './ports/clock';
export {
  isReservedBusinessSlug,
  isValidBusinessSlug,
  RESERVED_BUSINESS_SLUGS,
  suggestBusinessSlug,
  type ReservedBusinessSlug,
} from './onboarding/slug';

export {
  ALLOWED_IMAGE_MIME_TYPES,
  buildBusinessMediaPath,
  FileStorageError,
  isAllowedImageMimeType,
  isBusinessMediaPath,
  MAX_IMAGE_SIZE_BYTES,
  validateImageUpload,
  validateStorageObjectPath,
  type AllowedImageMimeType,
  type FileStorage,
  type FileStorageErrorCode,
  type UploadedImage,
  type UploadImageInput,
  type ValidatedUploadImageInput,
} from './ports/file-storage';

export {
  MESSAGE_LOG_STATUSES,
  MESSAGE_PROVIDERS,
  MESSAGE_TEMPLATE_KEYS,
  validateSendMessageInput,
  type MessageLogStatus,
  type MessageProvider,
  type MessageProviderName,
  type MessageTemplateKey,
  type SendMessageInput,
  type SendMessageResult,
} from './ports/message-provider';

export {
  generateAvailableSlots,
  type AvailabilityDay,
  type AvailabilityInput,
  type AvailabilityOptions,
  type AvailabilityService,
  type AvailabilityWindow,
  type AvailableSlot,
  type OccupiedRange,
} from './schedule/availability';

export {
  CLOCK_TIME_PATTERN,
  isValidClockTime,
  isValidTimeOffRange,
  isValidWorkingHoursDay,
  isValidWorkingHoursWeek,
  sortWorkingHoursForDisplay,
  WEEK_DISPLAY_ORDER,
  weekDisplayIndex,
  type TimeOffRange,
  type WorkingHoursDay,
} from './schedule/working-hours';

export {
  formatZonedDateTimeRange,
  getZonedDateLabel,
  getZonedTimeLabel,
  zonedDateTimeToUtcIso,
} from './schedule/timezone';

