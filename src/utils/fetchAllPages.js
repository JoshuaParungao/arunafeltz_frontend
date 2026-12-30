export async function fetchAllPages(
  fetchPage,
  {
    pageSize = 100,
    maxPages = 200,
    concurrency = 4,
    getItems = (res) => {
      if (Array.isArray(res?.data?.items)) return res.data.items
      if (Array.isArray(res?.data?.data)) return res.data.data
      if (Array.isArray(res?.data)) return res.data
      return []
    },
    getTotalPages = (res, firstItemsLength) => {
      const candidate =
        res?.data?.pagination?.totalPages ??
        res?.data?.meta?.totalPages ??
        res?.data?.meta?.total_pages ??
        res?.meta?.totalPages ??
        res?.meta?.total_pages ??
        res?.pagination?.totalPages
      if (candidate !== undefined && candidate !== null && Number(candidate) > 0) {
        return Math.max(1, Number(candidate))
      }
      const total =
        res?.data?.pagination?.totalItems ??
        res?.data?.pagination?.total ??
        res?.data?.meta?.total ??
        res?.meta?.total ??
        res?.pagination?.total
      if (total !== undefined && total !== null && Number(total) >= 0) {
        return Math.max(1, Math.ceil(Number(total) / pageSize) || 1)
      }
      return firstItemsLength >= pageSize ? 1 : 1
    },
    getTotal = (res, fallbackCount) => {
      const total =
        res?.data?.pagination?.totalItems ??
        res?.data?.pagination?.total ??
        res?.data?.meta?.total ??
        res?.meta?.total ??
        res?.pagination?.total
      return total !== undefined && total !== null ? Number(total) : fallbackCount
    },
    getId = (item) => item?.id,
  } = {}
) {
  const firstResponse = await fetchPage(1, pageSize)
  const firstItems = Array.isArray(getItems(firstResponse)) ? getItems(firstResponse) : []
  const totalPages = Math.max(1, Number(getTotalPages(firstResponse, firstItems.length) || 1))
  const total = Number(getTotal(firstResponse, firstItems.length))
  const pagesToFetch = Math.min(totalPages, maxPages)
  const truncated = totalPages > maxPages

  const seenIds = new Set()
  const items = []
  const pushUnique = (rows) => {
    for (const row of rows) {
      const id = getId ? getId(row) : undefined
      if (id !== undefined && id !== null) {
        if (seenIds.has(id)) continue
        seenIds.add(id)
      }
      items.push(row)
    }
  }

  pushUnique(firstItems)

  if (pagesToFetch > 1) {
    for (let startPage = 2; startPage <= pagesToFetch; startPage += concurrency) {
      const batchPages = []
      for (let p = startPage; p < startPage + concurrency && p <= pagesToFetch; p += 1) {
        batchPages.push(p)
      }
      const batchResponses = await Promise.all(batchPages.map((p) => fetchPage(p, pageSize)))
      for (const res of batchResponses) {
        const pageItems = Array.isArray(getItems(res)) ? getItems(res) : []
        pushUnique(pageItems)
      }
    }
  }

  return {
    items,
    total,
    totalPages,
    truncated,
    firstResponse,
  }
}
