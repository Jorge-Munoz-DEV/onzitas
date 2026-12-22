import {
  WHATSAPP_OPT_OUT_INSTRUCTION,
  WHATSAPP_OPT_OUT_KEYWORD,
  type AppointmentOrigin,
  type AppointmentStatus,
  type MessageLogStatus,
  type MessageProviderName,
  type MessageTemplateKey,
  type PredictionQueueStatus,
} from '@/core';

export { WHATSAPP_OPT_OUT_INSTRUCTION, WHATSAPP_OPT_OUT_KEYWORD };

export const REQUIRED_TEMPLATE_VARIABLES: Readonly<
  Record<MessageTemplateKey, readonly string[]>
> = {
  booking_confirmation: [
    'customerName',
    'businessName',
    'dateTimeLabel',
    'servicesLabel',
    'addressLabel',
    'tokenUrl',
  ],
  appointment_reminder: ['customerName', 'businessName', 'dateTimeLabel', 'tokenUrl'],
  queue_turn_near: ['customerName', 'businessName', 'position', 'tokenUrl'],
  slot_available: ['customerName', 'businessName', 'slotTimeLabel', 'tokenUrl'],
  reactivation: ['customerName', 'businessName', 'slotOneLabel', 'slotTwoLabel', 'bookingUrl'],
  receipt_summary: ['customerName', 'businessName', 'itemsSummary', 'totalCopLabel'],
};

export interface SuggestedServiceTemplate {
  readonly name: string;
  readonly durationMin: number;
  readonly suggestedPriceCop: number;
}

export interface VerticalManifest {
  readonly key: string;
  readonly displayName: string;
  readonly description: string;
  readonly defaultSessionTargetMin: number;
  readonly suggestedServices: readonly SuggestedServiceTemplate[];
}

export interface VerticalTermsCopy {
  readonly professionalSingular: string;
  readonly professionalPlural: string;
  readonly businessSingular: string;
  readonly customerSingular: string;
  readonly customerPlural: string;
  readonly sessionSingular: string;
  readonly queueSingular: string;
  readonly appointmentSingular: string;
}

export interface VerticalNavCopy {
  readonly today: string;
  readonly agenda: string;
  readonly quickAddLabel: string;
  readonly services: string;
  readonly profile: string;
}

export interface VerticalTodayCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly activeSessionBanner: string;
  readonly resumeSessionCta: string;
  readonly nextTurnBadge: string;
  readonly startSessionCta: string;
  readonly queueSectionTitle: string;
  readonly callCta: string;
  readonly markAbsentCta: string;
  readonly lateBadge: string;
  readonly waitTenMinCta: string;
  readonly moveToQueueCta: string;
  readonly noShowCta: string;
  readonly freeSlotPrompt: string;
  readonly emptyQueueTitle: string;
  readonly emptyQueueHint: string;
  readonly showQrCta: string;
  readonly queueLiveBadge: string;
  readonly queueEstimatedLabel: string;
  readonly queueEstimatePending: string;
  readonly freeSlotCallCta: string;
  readonly freeSlotNotifyCta: string;
  readonly freeSlotNotifyNotice: string;
  readonly offsetLaterAriaLabel: string;
  readonly offsetEarlierAriaLabel: string;
  readonly actionErrorNotice: string;
  readonly lateAppointmentTitle: string;
  readonly exceedsShiftBadge: string;
  readonly lateWaitConflictNotice: string;
  readonly pendingReceiptBanner: string;
  readonly openPendingReceiptCta: string;
}

export interface VerticalQueueCopy {
  readonly publicTitle: string;
  readonly publicSubtitle: string;
  readonly joinCta: string;
  readonly positionLabel: string;
  readonly estimatedStartLabel: string;
  readonly leaveQueueCta: string;
  readonly emptyPublicQueueTitle: string;
  readonly emptyPublicQueueHint: string;
  readonly quickAddTitle: string;
  readonly quickAddSubmitCta: string;
  readonly quickAddCloseCta: string;
  readonly quickAddSavingLabel: string;
  readonly quickAddDuplicateNotice: string;
  readonly quickAddNoServicesNotice: string;
  readonly nameLabel: string;
  readonly namePlaceholder: string;
  readonly phoneLabel: string;
  readonly phoneHint: string;
  readonly servicesLabel: string;
  readonly minutesShortUnit: string;
  readonly dataPolicyLabel: string;
  readonly dataPolicyLinkLabel: string;
  readonly dataPolicyRequiredError: string;
  readonly whatsappOptInLabel: string;
  readonly whatsappOptInHint: string;
  readonly honeypotLabel: string;
  readonly submittingLabel: string;
  readonly alreadyInQueueMessage: string;
  readonly noServicesTitle: string;
  readonly noServicesHint: string;
  readonly backToBusinessCta: string;
  readonly errors: {
    readonly generic: string;
    readonly rateLimited: string;
    readonly serviceUnavailable: string;
    readonly businessUnavailable: string;
    readonly businessClosed: string;
    readonly invalidData: string;
  };
}

export interface VerticalActiveSessionCopy {
  readonly title: string;
  readonly targetHint: string;
  readonly overTargetHint: string;
  readonly extrasTitle: string;
  readonly emptyExtrasHint: string;
  readonly subtotalLabel: string;
  readonly finishSessionCta: string;
  readonly finishingLabel: string;
  readonly emptySessionTitle: string;
  readonly emptySessionHint: string;
  readonly backToTodayCta: string;
  readonly plannedServicesTitle: string;
  readonly extraBadge: string;
  readonly sessionAlreadyActiveError: string;
  readonly actionErrorNotice: string;
  readonly receiptTitle: string;
  readonly receiptSubtitle: string;
  readonly paymentMethodsLabel: string;
  readonly amountReceivedLabel: string;
  readonly tipLabel: string;
  readonly totalWithTipLabel: string;
  readonly sendReceiptWhatsappCta: string;
  readonly sendReceiptSuccess: string;
  readonly sendReceiptBlockedOptOut: string;
  readonly sendReceiptBlockedLimit: string;
  readonly sendReceiptBlockedQuietHours: string;
  readonly sendReceiptError: string;
  readonly confirmPaymentCta: string;
  readonly confirmingPaymentLabel: string;
  readonly paymentConfirmedBadge: string;
  readonly paymentConfirmedHint: string;
  readonly noPaymentMethodsHint: string;
  readonly managePaymentMethodsCta: string;
  readonly receiptNotFoundTitle: string;
  readonly receiptNotFoundHint: string;
  readonly paymentAlreadyConfirmedError: string;
}

export interface VerticalPublicLandingCopy {
  readonly liveAvailableBadge: string;
  readonly liveQueueBadge: string;
  readonly liveBusyBadge: string;
  readonly closedNowBadge: string;
  readonly waitApproxUnit: string;
  readonly directionsCta: string;
  readonly servicesTitle: string;
  readonly emptyServicesTitle: string;
  readonly emptyServicesHint: string;
  readonly scheduleTitle: string;
  readonly breakLabel: string;
  readonly galleryTitle: string;
  readonly paymentMethodsTitle: string;
  readonly bookPrimaryCta: string;
  readonly joinTodayQueueCta: string;
}

export interface VerticalProfileCopy {
  readonly description: string;
  readonly publicDetailsTitle: string;
  readonly businessNameLabel: string;
  readonly professionalNameLabel: string;
  readonly bioLabel: string;
  readonly addressLabel: string;
  readonly latitudeLabel: string;
  readonly longitudeLabel: string;
  readonly instagramLabel: string;
  readonly tiktokLabel: string;
  readonly imagesSectionTitle: string;
  readonly avatarLabel: string;
  readonly galleryLabel: string;
  readonly galleryHint: string;
  readonly addImagesAction: string;
  readonly removeImageAction: string;
  readonly imageAlt: string;
  readonly paymentsTitle: string;
  readonly paymentsHint: string;
  readonly shareTitle: string;
  readonly copyLinkAction: string;
  readonly showQrAction: string;
  readonly linkCopied: string;
  readonly linkCopyError: string;
  readonly qrTitle: string;
  readonly qrHint: string;
  readonly downloadQrAction: string;
  readonly printQrAction: string;
  readonly closeAction: string;
  readonly saveAction: string;
  readonly savingLabel: string;
  readonly savedMessage: string;
  readonly cleanupWarning: string;
  readonly uploadError: string;
  readonly invalidData: string;
  readonly directionsCta: string;
  readonly messagingLinkTitle: string;
  readonly messagingLinkHint: string;
}

export interface VerticalMessagingCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly usageTitle: string;
  readonly usageHint: string;
  readonly limitReachedNotice: string;
  readonly inboxTitle: string;
  readonly inboxEmpty: string;
  readonly providerLabel: string;
  readonly testActionsTitle: string;
  readonly testActionsHint: string;
  readonly simulateOptOutCta: string;
  readonly simulateOptOutDone: string;
  readonly simulateOptOutAlready: string;
  readonly testSendCta: string;
  readonly optInBadge: string;
  readonly optedOutBadge: string;
  readonly actionErrorNotice: string;
  readonly providerNames: Readonly<Record<MessageProviderName, string>>;
  readonly statusLabels: Readonly<Record<MessageLogStatus, string>>;
  readonly templateLabels: Readonly<Record<MessageTemplateKey, string>>;
}

export interface VerticalServicesCopy {
  readonly description: string;
  readonly listAriaLabel: string;
  readonly newServiceAction: string;
  readonly formCreateTitle: string;
  readonly formEditTitle: string;
  readonly nameLabel: string;
  readonly priceCopLabel: string;
  readonly durationMinLabel: string;
  readonly photoLabel: string;
  readonly removePhotoAction: string;
  readonly photoAlt: string;
  readonly activeSwitchLabel: string;
  readonly activeBadge: string;
  readonly inactiveBadge: string;
  readonly activateAction: string;
  readonly deactivateAction: string;
  readonly editAction: string;
  readonly moveUpAction: string;
  readonly moveDownAction: string;
  readonly cancelAction: string;
  readonly saveCreateAction: string;
  readonly saveEditAction: string;
  readonly savingLabel: string;
  readonly savedMessage: string;
  readonly cleanupWarning: string;
  readonly uploadError: string;
  readonly invalidData: string;
  readonly emptyTitle: string;
  readonly emptyHint: string;
}

export interface VerticalBookingCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly stepLabels: readonly [string, string, string];
  readonly stepLabelPrefix: string;
  readonly stepServicesTitle: string;
  readonly stepDateTimeTitle: string;
  readonly stepCustomerTitle: string;
  readonly servicesHint: string;
  readonly emptyServicesTitle: string;
  readonly emptyServicesHint: string;
  readonly totalLabel: string;
  readonly durationLabel: string;
  readonly minutesShortUnit: string;
  readonly backAction: string;
  readonly continueAction: string;
  readonly loadingSlotsLabel: string;
  readonly loadSlotsError: string;
  readonly retryAction: string;
  readonly previousDaysAction: string;
  readonly nextDaysAction: string;
  readonly closedDayLabel: string;
  readonly emptySlotsTitle: string;
  readonly emptySlotsHint: string;
  readonly chooseSlotHint: string;
  readonly selectedSlotLabel: string;
  readonly nameLabel: string;
  readonly namePlaceholder: string;
  readonly phoneLabel: string;
  readonly phoneHint: string;
  readonly dataPolicyLabel: string;
  readonly dataPolicyLinkLabel: string;
  readonly dataPolicyRequiredError: string;
  readonly whatsappOptInLabel: string;
  readonly whatsappOptInHint: string;
  readonly honeypotLabel: string;
  readonly confirmBookingCta: string;
  readonly submittingLabel: string;
  readonly errors: {
    readonly generic: string;
    readonly slotTaken: string;
    readonly slotUnavailable: string;
    readonly rateLimited: string;
    readonly appointmentLimit: string;
    readonly businessUnavailable: string;
    readonly invalidData: string;
  };
}

export interface VerticalTokenCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly subtitle: string;
  readonly statusLabels: Readonly<Record<AppointmentStatus, string>>;
  readonly dateTimeLabel: string;
  readonly servicesTitle: string;
  readonly totalLabel: string;
  readonly durationLabel: string;
  readonly minutesShortUnit: string;
  readonly businessLabel: string;
  readonly addressLabel: string;
  readonly directionsCta: string;
  readonly confirmAttendanceCta: string;
  readonly confirmingLabel: string;
  readonly confirmedNotice: string;
  readonly confirmError: string;
  readonly confirmNotAllowed: string;
  readonly addToCalendarCta: string;
  readonly calendarError: string;
  readonly cancelCta: string;
  readonly cancelConfirmPrompt: string;
  readonly cancelConfirmCta: string;
  readonly cancelKeepCta: string;
  readonly cancellingLabel: string;
  readonly cancelledNotice: string;
  readonly cancellationWindowClosed: string;
  readonly cancelNotAllowed: string;
  readonly cancelError: string;
  readonly tokenCaption: string;
  readonly linkReservedNotice: string;
  readonly notFoundTitle: string;
  readonly notFoundHint: string;
  readonly backToBusinessCta: string;
  readonly queuePendingTitle: string;
  readonly queuePendingHint: string;
  readonly queueStatusLabels: Readonly<Record<PredictionQueueStatus, string>>;
  readonly queueLiveBadge: string;
  readonly queueEstimatePending: string;
  readonly queueExceedsShiftNotice: string;
  readonly queueLeftTitle: string;
  readonly queueLeftHint: string;
  readonly queueLeaveConfirmPrompt: string;
  readonly queueLeaveConfirmCta: string;
  readonly queueLeaveKeepCta: string;
  readonly queueLeavingLabel: string;
  readonly queueLeaveError: string;
  readonly queueRefreshError: string;
  readonly queueInProgressHint: string;
  readonly queueCompletedHint: string;
  readonly queueAbsentHint: string;
}

export interface VerticalTimeOffCopy {
  readonly title: string;
  readonly hint: string;
  readonly listAriaLabel: string;
  readonly upcomingTitle: string;
  readonly emptyTitle: string;
  readonly emptyHint: string;
  readonly startDateLabel: string;
  readonly startTimeLabel: string;
  readonly endDateLabel: string;
  readonly endTimeLabel: string;
  readonly reasonLabel: string;
  readonly reasonPlaceholder: string;
  readonly createAction: string;
  readonly deleteAction: string;
  readonly savingLabel: string;
  readonly savedMessage: string;
  readonly deletedMessage: string;
  readonly invalidData: string;
  readonly overlapError: string;
}

export interface VerticalAgendaCopy {
  readonly subtitle: string;
  readonly daySectionTitle: string;
  readonly dateInputLabel: string;
  readonly previousDayAction: string;
  readonly todayAction: string;
  readonly nextDayAction: string;
  readonly workingHoursPrefix: string;
  readonly closedDayBadge: string;
  readonly timelineAriaLabel: string;
  readonly freeSlotTitle: string;
  readonly freeSlotTapHint: string;
  readonly freeSlotNoServicesHint: string;
  readonly bookAtPrefix: string;
  readonly breakBlockTitle: string;
  readonly timeOffBlockTitle: string;
  readonly minutesShortUnit: string;
  readonly statusLabels: Readonly<Record<AppointmentStatus, string>>;
  readonly originLabels: Readonly<Record<AppointmentOrigin, string>>;
  readonly emptyClosedTitle: string;
  readonly emptyClosedHint: string;
  readonly emptyDayTitle: string;
  readonly emptyDayHint: string;
  readonly inactiveSectionTitle: string;
  readonly inactiveListAriaLabel: string;
  readonly manualFormTitle: string;
  readonly manualFormSubtitle: string;
  readonly startTimeLabel: string;
  readonly endTimePreviewLabel: string;
  readonly customerNameLabel: string;
  readonly customerNamePlaceholder: string;
  readonly phoneLabel: string;
  readonly phoneHint: string;
  readonly servicesLabel: string;
  readonly totalLabel: string;
  readonly durationLabel: string;
  readonly saveManualAction: string;
  readonly savingManualLabel: string;
  readonly cancelManualAction: string;
  readonly savedManualNotice: string;
  readonly confirmAction: string;
  readonly confirmingLabel: string;
  readonly rescheduleAction: string;
  readonly cancelAppointmentAction: string;
  readonly noShowAction: string;
  readonly cancelConfirmPrompt: string;
  readonly cancelConfirmAction: string;
  readonly noShowConfirmPrompt: string;
  readonly noShowConfirmAction: string;
  readonly keepAppointmentAction: string;
  readonly updatingStatusLabel: string;
  readonly rescheduleFormTitle: string;
  readonly rescheduleDateLabel: string;
  readonly rescheduleTimeLabel: string;
  readonly rescheduleQuickSlotsLabel: string;
  readonly rescheduleSaveAction: string;
  readonly reschedulingLabel: string;
  readonly rescheduleCancelAction: string;
  readonly confirmedNotice: string;
  readonly rescheduledNotice: string;
  readonly cancelledNotice: string;
  readonly noShowNotice: string;
  readonly errors: {
    readonly invalidInput: string;
    readonly slotTaken: string;
    readonly slotInPast: string;
    readonly outsideWorkingHours: string;
    readonly breakConflict: string;
    readonly timeOffConflict: string;
    readonly serviceNotAvailable: string;
    readonly notFound: string;
    readonly invalidTransition: string;
    readonly noShowBeforeStart: string;
    readonly managementGeneric: string;
    readonly generic: string;
  };
}

export interface VerticalScheduleCopy {
  readonly title: string;
  readonly hint: string;
  readonly saveAction: string;
  readonly savingLabel: string;
  readonly savedMessage: string;
  readonly invalidData: string;
  readonly timeOff: VerticalTimeOffCopy;
}

export interface VerticalOnboardingCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly stepLabels: readonly [string, string, string];
  readonly stepsAriaLabel: string;
  readonly stepLabelPrefix: string;
  readonly identityTitle: string;
  readonly identityHint: string;
  readonly businessNameLabel: string;
  readonly professionalNameLabel: string;
  readonly slugLabel: string;
  readonly slugHint: string;
  readonly slugCheckingHint: string;
  readonly slugAvailableHint: string;
  readonly slugTakenHint: string;
  readonly slugInvalidHint: string;
  readonly slugCheckFailedHint: string;
  readonly verticalLabel: string;
  readonly scheduleTitle: string;
  readonly scheduleHint: string;
  readonly weekdays: readonly [string, string, string, string, string, string, string];
  readonly workingLabel: string;
  readonly startTimeLabel: string;
  readonly endTimeLabel: string;
  readonly breakStartLabel: string;
  readonly breakEndLabel: string;
  readonly serviceTitle: string;
  readonly serviceHint: string;
  readonly serviceNameLabel: string;
  readonly priceLabel: string;
  readonly durationLabel: string;
  readonly backAction: string;
  readonly continueAction: string;
  readonly finishAction: string;
  readonly savingLabel: string;
  readonly openStatusLabel: string;
  readonly closedStatusLabel: string;
  readonly paymentMethodsSummary: string;
  readonly errors: {
    readonly invalidData: string;
    readonly slugUnavailable: string;
    readonly alreadyCompleted: string;
    readonly tryAgain: string;
  };
}

export type VerticalWhatsappTemplatesCopy = Readonly<Record<MessageTemplateKey, string>>;

export interface VerticalCopyDictionary {
  readonly terms: VerticalTermsCopy;
  readonly nav: VerticalNavCopy;
  readonly today: VerticalTodayCopy;
  readonly queue: VerticalQueueCopy;
  readonly activeSession: VerticalActiveSessionCopy;
  readonly publicLanding: VerticalPublicLandingCopy;
  readonly booking: VerticalBookingCopy;
  readonly token: VerticalTokenCopy;
  readonly onboarding: VerticalOnboardingCopy;
  readonly profile: VerticalProfileCopy;
  readonly services: VerticalServicesCopy;
  readonly agenda: VerticalAgendaCopy;
  readonly schedule: VerticalScheduleCopy;
  readonly messaging: VerticalMessagingCopy;
  readonly whatsappTemplates: VerticalWhatsappTemplatesCopy;
}

export interface VerticalThemeColors {
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceMuted: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly primary: string;
  readonly primaryForeground: string;
  readonly accent: string;
  readonly accentForeground: string;
  readonly accentSoft: string;
  readonly border: string;
  readonly statusWaiting: string;
  readonly statusWaitingInk: string;
  readonly statusActive: string;
  readonly statusActiveInk: string;
  readonly statusDone: string;
  readonly statusDoneInk: string;
  readonly statusLate: string;
  readonly statusLateInk: string;
}

export interface VerticalTheme {
  readonly colors: VerticalThemeColors;
  readonly radiusCard: string;
}

export interface VerticalDefinition {
  readonly manifest: VerticalManifest;
  readonly copy: VerticalCopyDictionary;
  readonly theme: VerticalTheme;
}

export const THEME_CSS_VARIABLE_MAP = {
  canvas: '--color-canvas',
  surface: '--color-surface',
  surfaceMuted: '--color-surface-muted',
  ink: '--color-ink',
  inkMuted: '--color-ink-muted',
  primary: '--color-primary',
  primaryForeground: '--color-primary-foreground',
  accent: '--color-accent',
  accentForeground: '--color-accent-foreground',
  accentSoft: '--color-accent-soft',
  border: '--color-border',
  statusWaiting: '--color-status-waiting',
  statusWaitingInk: '--color-status-waiting-ink',
  statusActive: '--color-status-active',
  statusActiveInk: '--color-status-active-ink',
  statusDone: '--color-status-done',
  statusDoneInk: '--color-status-done-ink',
  statusLate: '--color-status-late',
  statusLateInk: '--color-status-late-ink',
} as const;

export function themeToCssVariables(theme: VerticalTheme): Record<string, string> {
  const vars: Record<string, string> = {
    '--radius-card': theme.radiusCard,
  };
  const keys = Object.keys(THEME_CSS_VARIABLE_MAP) as Array<keyof typeof THEME_CSS_VARIABLE_MAP>;
  for (const key of keys) {
    vars[THEME_CSS_VARIABLE_MAP[key]] = theme.colors[key];
  }
  return vars;
}

const TEMPLATE_VARIABLE_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function renderWhatsappTemplate(
  copy: VerticalCopyDictionary,
  templateKey: MessageTemplateKey,
  variables: Readonly<Record<string, string>>,
): string {
  const rawTemplate = copy.whatsappTemplates[templateKey];
  return rawTemplate.replace(TEMPLATE_VARIABLE_REGEX, (_match, varName: string) => {
    const value = variables[varName];
    if (value === undefined) {
      throw new Error(`Falta la variable "${varName}" en la plantilla "${templateKey}".`);
    }
    return value;
  });
}

/**
 * Positional order (`{{1}}`, `{{2}}`…) of the bodies approved in Meta Business
 * Manager. Meta templates are fixed, so this order is canonical and does not
 * depend on the wording of each vertical's simulator copy.
 */
export const WHATSAPP_TEMPLATE_PARAMETER_ORDER: Readonly<
  Record<MessageTemplateKey, readonly string[]>
> = {
  booking_confirmation: [
    'customerName',
    'businessName',
    'dateTimeLabel',
    'servicesLabel',
    'addressLabel',
    'tokenUrl',
  ],
  appointment_reminder: ['customerName', 'businessName', 'dateTimeLabel', 'tokenUrl'],
  queue_turn_near: ['customerName', 'businessName', 'position', 'tokenUrl'],
  slot_available: ['customerName', 'businessName', 'slotTimeLabel', 'tokenUrl'],
  reactivation: ['customerName', 'businessName', 'slotOneLabel', 'slotTwoLabel', 'bookingUrl'],
  receipt_summary: ['businessName', 'customerName', 'itemsSummary', 'totalCopLabel'],
};

/** Returns the body parameters for a template in the approved positional order. */
export function getWhatsappTemplateParameterValues(
  templateKey: MessageTemplateKey,
  variables: Readonly<Record<string, string>>,
): readonly string[] {
  return WHATSAPP_TEMPLATE_PARAMETER_ORDER[templateKey].map((varName) => {
    const value = variables[varName];
    if (value === undefined) {
      throw new Error(`Falta la variable "${varName}" en la plantilla "${templateKey}".`);
    }
    return value;
  });
}

function parseHexChannel(hex: string, offset: number): number {
  const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function getRelativeLuminance(hexColor: string): number {
  const normalized = hexColor.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Color hexadecimal inválido: ${hexColor}`);
  }
  const r = parseHexChannel(normalized, 1);
  const g = parseHexChannel(normalized, 3);
  const b = parseHexChannel(normalized, 5);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const lumA = getRelativeLuminance(foregroundHex);
  const lumB = getRelativeLuminance(backgroundHex);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}
