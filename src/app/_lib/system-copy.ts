// Neutral system copy (legal pages and error screens per SPEC §14).
// Vertical-specific wording stays in each vertical copy file; this module only
// covers screens that are not part of any vertical.

export const PRIVACY_COPY = {
  eyebrow: 'Privacidad',
  title: 'Política de tratamiento de datos personales',
  updatedLabel: 'Última actualización: 13 de diciembre de 2026',
  intro:
    'Esta política explica quién trata tus datos, para qué los usamos, qué datos recolectamos y cómo puedes ejercer tus derechos como titular (Ley 1581 de 2012, Colombia).',
  sections: [
    {
      title: 'Quién trata tus datos',
      body: [
        'El negocio al que le haces una reserva o a cuya fila virtual entras es el responsable del tratamiento de tus datos. La plataforma actúa como encargada técnica: guarda la información y la muestra solo al profesional de ese negocio.',
        'Tus datos no se comparten entre negocios distintos ni se venden a terceros.',
      ],
    },
    {
      title: 'Para qué usamos tus datos',
      body: [
        'Gestionar tu cita o tu turno en la fila virtual, avisarte sobre cambios y responder solicitudes de soporte del negocio.',
        'Si autorizas los avisos por WhatsApp, enviarte recordatorios y mensajes relacionados con tu turno. Puedes rechazarlo sin afectar tu reserva.',
        'Medir el uso de la plataforma con eventos técnicos agregados (por ejemplo, si una reserva se creó desde el enlace público), sin datos personales.',
      ],
    },
    {
      title: 'Qué datos recolectamos',
      body: [
        'Solo tu nombre y tu número de celular, junto con los servicios que eliges, la fecha y hora del turno y la confirmación de aceptación de esta política.',
        'Registramos además datos técnicos mínimos para prevenir abuso (por ejemplo, un identificador hash de la conexión y del celular usados al reservar). No guardamos tu dirección IP ni tu número en esos registros de seguridad.',
      ],
    },
    {
      title: 'Por cuánto tiempo',
      body: [
        'Los datos del turno se conservan mientras el negocio necesite la historia de atendidos para su operación y para los totales contables históricos. Si pides la supresión, tus datos personales se anonimizan y los totales contables se mantienen sin identificarte.',
      ],
    },
    {
      title: 'Tus derechos',
      body: [
        'Puedes conocer, actualizar, rectificar o suprimir tus datos, revocar la autorización y presentar quejas ante la Superintendencia de Industria y Comercio.',
        'Para ejercerlos, usa el enlace privado de tu cita o turno (/t/…) o escribe al negocio por el WhatsApp o la dirección publicados en su página. El negocio trasladará la solicitud y la plataforma aplicará la anonimización registrada como solicitud de supresión.',
      ],
    },
    {
      title: 'Avisos por WhatsApp',
      body: [
        'La autorización para avisos por WhatsApp es opcional y se marca de forma independiente al aceptar esta política. Puedes darte de baja cuando quieras respondiendo BAJA al último mensaje recibido.',
      ],
    },
  ],
  backToHomeAction: 'Volver al inicio',
  contactTitle: 'Canal de atención',
  contactBody:
    'El negocio donde registraste tu cita o turno es tu canal directo. También puedes usar el enlace privado para gestionar tu turno sin necesidad de crear una cuenta.',
} as const;

export const SYSTEM_ERROR_COPY = {
  notFoundTitle: 'No encontramos esta página',
  notFoundHint: 'El enlace puede haber cambiado o estar incompleto. Vuelve al inicio para continuar.',
  goHomeAction: 'Ir al inicio',
  errorTitle: 'Algo salió mal',
  errorHint: 'No pudimos mostrar esta página. Inténtalo de nuevo en unos segundos.',
  retryAction: 'Reintentar',
} as const;
