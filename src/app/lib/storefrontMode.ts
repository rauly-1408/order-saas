type OrderChannels = { takeawayEnabled?: boolean; deliveryEnabled?: boolean };

// La carta QR nunca ofrece pedidos. Sin canales configurados la web también
// queda consultable, sin depender de un carrito o canal guardado en el móvil.
export function storefrontMode(settings?: OrderChannels, partnerCount = 0, localMenu = false) {
  const hasPickup = !localMenu && settings?.takeawayEnabled !== false;
  const hasDelivery = !localMenu && (settings?.deliveryEnabled === true || partnerCount > 0);
  return { hasPickup, hasDelivery, menuOnly: !hasPickup && !hasDelivery };
}
