export function outstandingCustomerCredit(customerId, sales, orders, excludedOrderId = null) {
  if (!customerId) return 0;
  const salesBalance = sales
    .filter(sale => sale.customerId === customerId)
    .reduce((sum, sale) => sum + Math.max(0, Number(sale.balanceDue || 0)), 0);
  const orderBalance = orders
    .filter(order => order.customerId === customerId
      && order.id !== excludedOrderId
      && order.status !== 'Cancelled')
    .reduce((sum, order) => sum + Math.max(0, Number(order.total || 0) - Number(order.amount_paid || 0)), 0);
  return salesBalance + orderBalance;
}

export function orderCreditValidationError(order, customer, existingCredit) {
  const balanceDue = Math.max(0, Number(order.total || 0) - Number(order.amount_paid || 0));
  if (!balanceDue) return null;
  if (!customer) return 'An active registered customer is required to fulfil an order with an unpaid balance';
  if (Number(existingCredit) + balanceDue > Number(customer.credit_limit || 0)) {
    return 'Order exceeds the customer credit limit';
  }
  return null;
}
