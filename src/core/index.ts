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
  APPOINTMENT_REMINDER_MAX_WINDOW_MIN,
  APPOINTMENT_REMINDER_MIN_WINDOW_MIN,
  applyOptOutTransition,
  AUTOMATED_MESSAGE_TEMPLATES,
  buildBookingConfirmationDedupeKey,
  buildReactivationDedupeKey,
  buildReceiptSummaryDedupeKey,
  buildReminderDedupeKey,
  buildSlotOfferDedupeKey,
  buildTurnNearDedupeKey,
  DEFAULT_MESSAGING_TIME_ZONE,
  EARLY_REMINDER_BEFORE_HOUR,
  EARLY_REMINDER_END_MINUTE_OF_DAY,
  EARLY_REMINDER_START_MINUTE_OF_DAY,
  evaluateMessagePolicy,
  formatCopLabel,
  formatMessageDateTimeLabel,
  getBillingMonth,
  getLocalStamp,
  getReactivationCycle,
  getZonedDateTimeParts,
  hasOptOutInstruction,
  hasWhatsappConsent,
  isAppointmentReminderDue,
  isAutomatedMessageTemplate,
  isReactivationEligible,
  isReactivationWindowOpen,
  isWhatsappOptOutCommand,
  isWithinMessagingWindow,
  MESSAGING_WINDOW_END_HOUR,
  MESSAGING_WINDOW_START_HOUR,
  REACTIVATION_INACTIVE_DAYS,
  REACTIVATION_REQUIRED_SLOTS,
  REACTIVATION_WINDOW_END_HOUR,
  REACTIVATION_WINDOW_START_HOUR,
  WHATSAPP_OPT_OUT_INSTRUCTION,
  WHATSAPP_OPT_OUT_KEYWORD,
  type EvaluateMessagePolicyInput,
  type MessagePolicyBlockedStatus,
  type MessagePolicyDecision,
  type MessagingCustomerState,
  type OptOutTransition,
  type ReactivationEligibilityInput,
  type ZonedDateTimeParts,
} from './messaging/policy';

export {
  sendBusinessMessage,
  type BlockedMessageLogEntry,
  type BlockedMessageLogResult,
  type MessageLogPort,
  type SendBusinessMessageCommand,
  type SendBusinessMessageDependencies,
  type SendBusinessMessageResult,
} from './messaging/send-business-message';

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
  buildPredictionQueueEntries,
  groupHistorySamplesByService,
  type QueueContextEntry,
  type QueueContextHistorySample,
  type QueueContextService,
} from './queue/queue-context';

export {
  BOOKING_HORIZON_DAYS,
  BOOKING_MIN_LEAD_MINUTES,
  BOOKING_SLOT_STEP_MIN,
  COLOMBIAN_E164_PHONE_PATTERN,
  COLOMBIAN_LOCAL_MOBILE_PATTERN,
  COLOMBIAN_LOCAL_PHONE_PATTERN,
  computePublicBookingAvailability,
  DEFAULT_PHONE_COUNTRY_PREFIX,
  E164_PHONE_PATTERN,
  httpStatusForPublicBookingError,
  isHoneypotTriggered,
  isSlotInAvailabilityWindow,
  isValidE164Phone,
  mapPublicBookingRpcResponse,
  MAX_ACTIVE_FUTURE_APPOINTMENTS_PER_CUSTOMER,
  MAX_SERVICES_PER_BOOKING,
  normalizePhoneToE164,
  PUBLIC_BOOKING_ERROR_CODES,
  PUBLIC_BOOKING_GATEWAY_MAX_ATTEMPTS,
  PUBLIC_BOOKING_IP_MAX_ATTEMPTS,
  PUBLIC_BOOKING_PHONE_MAX_ATTEMPTS,
  PUBLIC_BOOKING_RATE_WINDOW_SEC,
  type PublicBookingAvailabilityResult,
  type PublicBookingConfirmation,
  type PublicBookingErrorCode,
  type PublicBookingResult,
  type PublicBookingScheduleContext,
  type PublicBookingServiceOption,
} from './booking/public-booking';

export {
  ACCESS_TOKEN_PATTERN,
  APPOINTMENT_ACTION_ERROR_CODES,
  APPOINTMENT_STATUSES,
  CANCELLATION_MIN_LEAD_MINUTES,
  canConfirmAppointmentAttendance,
  canCustomerCancelAppointment,
  isValidAccessToken,
  mapAppointmentTokenActionResponse,
  type AppointmentActionErrorCode,
  type AppointmentActionResult,
  type AppointmentStatus,
  type PublicTokenView,
  type TokenAppointmentBusiness,
  type TokenAppointmentService,
  type TokenAppointmentView,
  type TokenQueueView,
} from './booking/appointment-token';

export {
  buildAppointmentCalendarIcs,
  type CalendarEventInput,
} from './booking/calendar';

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

export {
  APPOINTMENT_ORIGINS,
  buildDailyAgendaTimeline,
  computeManualAppointmentEndLabel,
  getZonedDayUtcBounds,
  isValidCalendarDate,
  MANUAL_BOOKING_ERROR_CODES,
  mapManualBookingRpcResponse,
  resolveSelectedAgendaDate,
  shiftCalendarDate,
  type AgendaActiveServiceOption,
  type AgendaAppointmentRecord,
  type AgendaAppointmentServiceSnapshot,
  type AgendaTimeOffRecord,
  type AppointmentOrigin,
  type DailyAgendaBlock,
  type DailyAgendaInput,
  type DailyAgendaTimeline,
  type FreeSlotStartOption,
  type ManualBookingConfirmation,
  type ManualBookingErrorCode,
  type ManualBookingResult,
} from './agenda/daily-agenda';

export {
  ALLOWED_APPOINTMENT_TRANSITIONS,
  APPOINTMENT_MANAGEMENT_ERROR_CODES,
  canMarkAppointmentNoShow,
  canPanelTransitionAppointmentStatus,
  canTransitionAppointmentStatus,
  getAgendaAppointmentActions,
  getAllowedNextAppointmentStatuses,
  isAppointmentStatus,
  isPanelTargetAppointmentStatus,
  isReschedulableAppointmentStatus,
  isTerminalAppointmentStatus,
  mapPanelAppointmentStatusRpcResponse,
  mapRescheduleAppointmentRpcResponse,
  PANEL_TARGET_APPOINTMENT_STATUSES,
  RESCHEDULABLE_APPOINTMENT_STATUSES,
  TERMINAL_APPOINTMENT_STATUSES,
  validateAppointmentStatusTransition,
  type AgendaAppointmentActions,
  type AppointmentManagementErrorCode,
  type AppointmentTransitionRejectionReason,
  type AppointmentTransitionValidation,
  type PanelAppointmentStatusResult,
  type PanelTargetAppointmentStatus,
  type ReschedulableAppointmentStatus,
  type RescheduleAppointmentResult,
  type TerminalAppointmentStatus,
} from './agenda/appointment-status';



export {
  estimateServiceDurationMin,
  estimateTurnDurationMin,
  MAX_ESTIMATED_DURATION_MIN,
  MIN_ESTIMATED_DURATION_MIN,
  MIN_HISTORY_SAMPLES,
  MOVING_AVERAGE_WINDOW,
  type ServiceDurationInput,
  type SingleServiceSessionSample,
} from './queue/duration-estimate';

export {
  DEFAULT_LATE_TOLERANCE_MIN,
  detectLateAppointments,
  estimateQueueWaitMin,
  MAX_MANUAL_OFFSET_MIN,
  predictQueueTimeline,
  projectQueueBusyRanges,
  QUEUE_DISPLAY_ROUNDING_MIN,
  suggestFreedGapEntry,
  type FreedGapSuggestion,
  type LateAppointment,
  type LateAppointmentInput,
  type PredictedQueueEntry,
  type PredictionActiveSession,
  type PredictionAppointmentStatus,
  type PredictionFixedAppointment,
  type PredictionQueueEntry,
  type PredictionQueueStatus,
  type PredictionRange,
  type QueuePrediction,
  type QueuePredictionInput,
} from './queue/queue-prediction';

export {
  LATE_APPOINTMENT_ACTIONS,
  mapProfessionalQueueRpcResponse,
  normalizeQueueOffsetDelta,
  PROFESSIONAL_QUEUE_ERROR_CODES,
  PROFESSIONAL_QUEUE_STATUS_TARGETS,
  QUEUE_OFFSET_STEP_MIN,
  type LateAppointmentAction,
  type ProfessionalQueueErrorCode,
  type ProfessionalQueueResult,
  type ProfessionalQueueStatusTarget,
  type ProfessionalQueueSuccess,
} from './queue/professional-queue-controls';

export {
  httpStatusForPublicQueueJoinError,
  mapPublicQueueJoinRpcResponse,
  PUBLIC_QUEUE_JOIN_ERROR_CODES,
  PUBLIC_QUEUE_JOIN_GATEWAY_MAX_ATTEMPTS,
  PUBLIC_QUEUE_JOIN_IP_MAX_ATTEMPTS,
  PUBLIC_QUEUE_JOIN_PHONE_MAX_ATTEMPTS,
  PUBLIC_QUEUE_JOIN_RATE_WINDOW_SEC,
  type PublicQueueJoinConfirmation,
  type PublicQueueJoinErrorCode,
  type PublicQueueJoinResult,
} from './queue/public-queue-join';

export {
  computeSessionTimer,
  DEFAULT_SESSION_TARGET_MIN,
  formatElapsedDuration,
  type SessionTimerSnapshot,
} from './session/session-timer';

export {
  DEFAULT_IMMEDIATE_APPOINTMENT_WINDOW_MIN,
  mapFinishSessionRpcResponse,
  mapStartSessionRpcResponse,
  selectNextTurnForToday,
  SESSION_ERROR_CODES,
  SESSION_SOURCE_TYPES,
  type NextTurnAppointmentInput,
  type NextTurnCandidate,
  type NextTurnQueueInput,
  type NextTurnSelectionInput,
  type SessionErrorCode,
  type SessionFinishResult,
  type SessionSourceType,
  type SessionStartResult,
} from './session/session-lifecycle';

export {
  applyOptimisticExtraToggle,
  buildSessionExtraOptions,
  computeSessionSubtotalCop,
  mapSetSessionExtraRpcResponse,
  SESSION_EXTRA_ERROR_CODES,
  type SessionCatalogService,
  type SessionExtraErrorCode,
  type SessionExtraOption,
  type SessionLineItem,
  type SetSessionExtraResult,
} from './session/session-extras';

export {
  buildSessionReceiptSummary,
  computeArrivalDelaySec,
  freezeSessionItemSnapshot,
  type BuildSessionReceiptSummaryInput,
  type FreezeServiceInput,
  type FrozenSessionItemSnapshot,
  type SessionReceiptSummary,
} from './session/session-receipt';

export {
  computeTotalPaidCop,
  mapConfirmPaymentRpcResponse,
  PAYMENT_CONFIRMATION_ERROR_CODES,
  QUICK_TIP_OPTIONS_COP,
  RECEIPT_STATUSES,
  resolveDefaultPaymentMethodCode,
  type ConfirmPaymentResult,
  type PaymentConfirmationErrorCode,
  type PaymentMethodChoice,
  type ReceiptStatus,
} from './session/session-payment';
