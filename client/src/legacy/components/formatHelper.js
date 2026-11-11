export const formatCurrency = (price) => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 2,
  }).format(price);
};

export const formatDate = (dateString) => {
  if (!dateString) return '—'; // or return an empty string or placeholder
  const date = new Date(dateString);
  if (isNaN(date)) return 'Invalid Date';

  return new Intl.DateTimeFormat('en-NG', {
    year: 'numeric',
    month: 'long',
    day: '2-digit',
  }).format(date);
};

export const formatTime = (time) => {
  if (!time) return '—';
  return new Date(time).toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Africa/Lagos',
  });
};
