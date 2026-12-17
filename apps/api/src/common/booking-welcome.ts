type WelcomeProperty = {
  title: string;
  area?: string | null;
  city?: string | null;
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export function bookingWelcomeMessage(guestName: string, property: WelcomeProperty) {
  return `Dear ${guestName},\n\nThank you  for booking with us. \n\n\nOur standard check in time is 14:00hrs and check out time is 10:00hrs.\n\nYou will need to present your ID to security when coming  to the apartment.  \n\nThe apartments location is below; \n\n${bookingWelcomeLocation(property)}\n\nWe will meet you at the apartment and give you the keys and WiFi code to the apartment.\n\nWherever necessary,  we can also facilitate a self check-in to accommodate a smooth check-in process if you prefer or whenever necessary. \n\nWe will send you the apartment information closer to your check in date.   \n\nShould you have any further queries feel free to contact us via WhatsApp on +254117123456 or call directly on 0791497065.\n\nWarm regards`;
}

export function bookingConfirmationMessage(
  guestName: string,
  property: WelcomeProperty,
  checkIn: Date,
  checkOut: Date,
) {
  const date = (value: Date) => value.toISOString().slice(0, 10);
  return `Booking confirmed\n\nHello ${guestName}, your stay at ${property.title} is confirmed for ${date(checkIn)} to ${date(checkOut)}.\n\nYour location will be sent one day before check-in. Your room number, Wi-Fi details, and self check-in door code will be sent on your check-in day.\n\nWe look forward to welcoming you.\n\nWarm regards,\n${property.title}`;
}

export function bookingWelcomeLocation(property: WelcomeProperty) {
  const parts = [property.area, property.city, property.country]
    .filter(Boolean)
    .filter((value, index, all) => all.findIndex((part) => part?.toLowerCase() === value?.toLowerCase()) === index);
  return (parts.length ? parts : [property.title]).join(', ');
}

export function bookingWelcomeMapUrl(property: WelcomeProperty) {
  if (property.title.toLowerCase().includes('valley heights'))
    return 'https://maps.app.goo.gl/pPeRQmTBxasmHiGCA?g_st=com.google.maps.preview.copy';
  if (property.latitude != null && property.longitude != null)
    return `https://maps.google.com/maps?q=${property.latitude},${property.longitude}&hl=en`;
  return `https://maps.google.com/maps?q=${encodeURIComponent(bookingWelcomeLocation(property))}&hl=en`;
}
