import apiClient from "../../lib/apiClient"

export async function getSales(params = {}) {
  const response = await apiClient.get("/sales", { params })
  return response.data
}

export async function getSalesMetrics(params = {}) {
  const response = await apiClient.get("/sales/metrics", { params })
  return response.data
}

export async function getSaleById(id) {
  const response = await apiClient.get(`/sales/${id}`)
  return response.data
}

export async function createSale(payload) {
  const response = await apiClient.post("/sales", payload)
  return response.data
}

export async function createSaleCreditAccount(id, payload) {
  const response = await apiClient.post(`/sales/${id}/credit-account`, payload)
  return response.data
}

export async function cancelSale(id, payload) {
  const response = await apiClient.patch(`/sales/${id}/cancel`, payload)
  return response.data
}

export async function createSaleReturn(id, payload) {
  const response = await apiClient.post(`/sales/${id}/returns`, payload)
  return response.data
}

export async function appendSaleItems(id, payload) {
  const response = await apiClient.post(`/sales/${id}/items`, payload)
  return response.data
}

export async function swapSaleSerial(id, payload) {
  const response = await apiClient.post(`/sales/${id}/swap-serial`, payload)
  return response.data
}

export async function excludeTestSale(id, payload = {}) {
  const response = await apiClient.post(`/sales/${id}/exclude-test`, payload)
  return response.data
}
