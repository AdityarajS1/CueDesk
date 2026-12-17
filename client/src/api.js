export async function api(path, body) {
  const options = { signal: AbortSignal.timeout(10000), cache: 'no-store' };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch('/api' + path, options);
  } catch {
    throw new Error('Connection lost. Refresh the board to check the current session.');
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Unable to reach the club. Please try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}
