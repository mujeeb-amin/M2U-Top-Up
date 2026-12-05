const baseUrl =
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export const api = {
  async health() {
    const response = await fetch(`${baseUrl}/health`);
    if (!response.ok) throw new Error(`API returned ${response.status}`);
    return response.json();
  },
};
