import api from './api';

const createSlot = async (slotData) => (await api.post('/slots', slotData)).data;
const getSlots = async (params) => (await api.get('/slots', { params })).data;
const getSlotById = async (slotId) => (await api.get(`/slots/${slotId}`)).data;
const updateSlot = async (slotId, slotData) => (await api.put(`/slots/${slotId}`, slotData)).data;
const updateLocationPricing = async (location, peakPeriods) => (
  await api.put('/slots/pricing', { location, peakPeriods })
).data;
const deleteSlot = async (slotId) => (await api.delete(`/slots/${slotId}`)).data;
const getSlotQuote = async (slotId, from, to) => (
  await api.get(`/slots/${slotId}/quote`, { params: { from, to } })
).data;
const getAvailableSlots = async (from, to, location) => (
  await api.get('/slots/available', { params: { from, to, ...(location ? { location } : {}) } })
).data;
const getSlotStats = async () => (await api.get('/slots/stats')).data;
const getAvailabilityForecast = async (location, date) => (
  await api.get('/slots/forecast', { params: { location, date } })
).data;
const getDemandHeatmap = async (date, hour) => (
  await api.get('/slots/demand-heatmap', { params: { date, hour } })
).data;

export default {
  createSlot,
  getSlots,
  getSlotById,
  updateSlot,
  updateLocationPricing,
  deleteSlot,
  getSlotQuote,
  getAvailableSlots,
  getSlotStats,
  getAvailabilityForecast,
  getDemandHeatmap,
};
