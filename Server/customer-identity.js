function normalizeText(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.startsWith('254') ? `0${digits.slice(3)}` : digits;
}

export function findDuplicateCustomer(customers, candidate, excludeId = null) {
  const phone = normalizePhone(candidate.phone);
  const email = normalizeText(candidate.email);
  const name = normalizeText(candidate.name);
  const shop = normalizeText(candidate.shop_name || candidate.shopName || candidate.business_name || candidate.businessName);

  return customers.find(customer => {
    if (customer.id === excludeId) return false;

    const samePhone = phone && normalizePhone(customer.phone) === phone;
    const sameEmail = email && normalizeText(customer.email) === email;
    const customerShop = normalizeText(customer.shop_name || customer.business_name);
    const sameNameAndShop = name && normalizeText(customer.name) === name && customerShop === shop;
    return samePhone || sameEmail || sameNameAndShop;
  }) || null;
}
