"use client"

import type React from "react"

import { useState, useCallback } from "react"
import { Upload, FileJson, Download, BarChart3, Clock, Hash, AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts"

interface LogEntry {
  "@timestamp": string
  "log_processed.uri": string
  "log_processed.status": string
  latency: string
}

interface AggregatedLog {
  pattern: string
  count: number
  avgLatency: number
  minLatency: number
  maxLatency: number
  status200: number
  status4xx: number
  status5xx: number
  statusOther: number
  originalUris: string[]
}

function normalizeUri(uri: string): string {
  // First, strip query parameters - only consider the base path
  const basePath = uri.split("?")[0]

  // Split URI into segments
  const segments = basePath.split("/")

  // Process each segment
  const normalized = segments.map((segment) => {
    // Skip empty segments
    if (!segment) return segment

    // Check if segment is a numeric ID (long number like 7253306624435462144)
    if (/^\d{10,}$/.test(segment)) {
      return "{id}"
    }

    // Check if segment looks like a shorter numeric ID (4-9 digits)
    if (/^\d{4,9}$/.test(segment)) {
      return "{id}"
    }

    return segment
  })

  return normalized.join("/")
}

export default function LogAnalyzer() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [aggregatedLogs, setAggregatedLogs] = useState<AggregatedLog[]>([])
  const [searchTerm, setSearchTerm] = useState("")
  const [isDragging, setIsDragging] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)

  const processLogs = useCallback((rawLogs: LogEntry[]) => {
    const aggregation = new Map<string, AggregatedLog>()

    rawLogs.forEach((log) => {
      const pattern = normalizeUri(log["log_processed.uri"])
      const latency = Number.parseFloat(log.latency)
      const status = Number.parseInt(log["log_processed.status"])

      if (!aggregation.has(pattern)) {
        aggregation.set(pattern, {
          pattern,
          count: 0,
          avgLatency: 0,
          minLatency: Number.POSITIVE_INFINITY,
          maxLatency: Number.NEGATIVE_INFINITY,
          status200: 0,
          status4xx: 0,
          status5xx: 0,
          statusOther: 0,
          originalUris: [],
        })
      }

      const agg = aggregation.get(pattern)!
      agg.count++
      agg.avgLatency += latency
      agg.minLatency = Math.min(agg.minLatency, latency)
      agg.maxLatency = Math.max(agg.maxLatency, latency)

      if (status >= 200 && status < 300) agg.status200++
      else if (status >= 400 && status < 500) agg.status4xx++
      else if (status >= 500) agg.status5xx++
      else agg.statusOther++

      // Store unique original URIs (up to 5 for reference)
      if (agg.originalUris.length < 5 && !agg.originalUris.includes(log["log_processed.uri"])) {
        agg.originalUris.push(log["log_processed.uri"])
      }
    })

    // Calculate averages
    aggregation.forEach((agg) => {
      agg.avgLatency = agg.avgLatency / agg.count
    })

    // Sort by count descending
    const sorted = Array.from(aggregation.values()).sort((a, b) => b.count - a.count)
    setAggregatedLogs(sorted)
  }, [])

  const handleFileUpload = useCallback(
    (file: File) => {
      setFileName(file.name)
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const content = e.target?.result as string
          const parsed = JSON.parse(content) as LogEntry[]
          setLogs(parsed)
          processLogs(parsed)
        } catch (error) {
          console.error("Error parsing JSON:", error)
          alert("Error parsing JSON file. Please ensure it's a valid JSON array.")
        }
      }
      reader.readAsText(file)
    },
    [processLogs],
  )

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragging(false)
      const file = e.dataTransfer.files[0]
      if (file && file.name.endsWith(".json")) {
        handleFileUpload(file)
      } else {
        alert("Please upload a JSON file")
      }
    },
    [handleFileUpload],
  )

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const exportToCSV = useCallback(() => {
    const headers = [
      "Aggregated URI Pattern",
      "Request Count",
      "Avg Latency (ms)",
      "Min Latency (ms)",
      "Max Latency (ms)",
      "2xx Count",
      "4xx Count",
      "5xx Count",
      "Other Status Count",
      "Sample URIs",
    ]

    const rows = aggregatedLogs.map((log) => [
      log.pattern,
      log.count,
      log.avgLatency.toFixed(4),
      log.minLatency.toFixed(4),
      log.maxLatency.toFixed(4),
      log.status200,
      log.status4xx,
      log.status5xx,
      log.statusOther,
      log.originalUris.join(" | "),
    ])

    const csvContent = [headers.join(","), ...rows.map((row) => row.map((cell) => `"${cell}"`).join(","))].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "aggregated-logs.csv"
    a.click()
    URL.revokeObjectURL(url)
  }, [aggregatedLogs, searchTerm])

  const filteredLogs = aggregatedLogs.filter((log) => log.pattern.toLowerCase().includes(searchTerm.toLowerCase()))

  const totalRequests = aggregatedLogs.reduce((sum, log) => sum + log.count, 0)
  const avgLatency =
    aggregatedLogs.length > 0
      ? aggregatedLogs.reduce((sum, log) => sum + log.avgLatency * log.count, 0) / totalRequests
      : 0
  const uniquePatterns = aggregatedLogs.length

  const topEndpoints = filteredLogs.slice(0, 10)
  const slowestEndpoints = [...filteredLogs].sort((a, b) => b.avgLatency - a.avgLatency).slice(0, 10)

  const statusDistribution = [
    { name: "2xx Success", value: aggregatedLogs.reduce((sum, log) => sum + log.status200, 0), color: "#4ade80" },
    { name: "4xx Client Error", value: aggregatedLogs.reduce((sum, log) => sum + log.status4xx, 0), color: "#facc15" },
    { name: "5xx Server Error", value: aggregatedLogs.reduce((sum, log) => sum + log.status5xx, 0), color: "#f87171" },
    { name: "Other", value: aggregatedLogs.reduce((sum, log) => sum + log.statusOther, 0), color: "#94a3b8" },
  ].filter((s) => s.value > 0)

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Log Analyzer</h1>
        <p className="text-muted-foreground">
          Upload your JSON logs to aggregate similar URIs and analyze latency patterns
        </p>
      </div>

      {logs.length === 0 ? (
        <Card
          className={`border-2 border-dashed transition-colors ${
            isDragging ? "border-primary bg-primary/5" : "border-muted-foreground/25"
          }`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
        >
          <CardContent className="flex flex-col items-center justify-center py-16">
            <div className="rounded-full bg-primary/10 p-4 mb-4">
              <FileJson className="h-10 w-10 text-primary" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Upload JSON Logs</h3>
            <p className="text-muted-foreground text-center mb-6 max-w-md">
              Drag and drop your JSON log file here, or click to browse. The file should contain an array of log entries
              with timestamp, URI, status, and latency fields.
            </p>
            <label htmlFor="file-upload">
              <Button asChild>
                <span>
                  <Upload className="mr-2 h-4 w-4" />
                  Select JSON File
                </span>
              </Button>
            </label>
            <input
              id="file-upload"
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFileUpload(file)
              }}
            />
            <div className="mt-6 p-4 bg-muted rounded-lg">
              <p className="text-sm text-muted-foreground font-medium mb-2">Expected JSON format:</p>
              <pre className="text-xs text-muted-foreground overflow-x-auto">
                {`[
  {
    "@timestamp": "2025-11-28 05:13:24.258",
    "log_processed.uri": "/v1/exo/attendance/78220",
    "log_processed.status": "200",
    "latency": "7.3994"
  }
]`}
              </pre>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Stats Overview */}
          <div className="grid gap-4 md:grid-cols-4 mb-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Total Requests</CardTitle>
                <Hash className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{totalRequests.toLocaleString()}</div>
                <p className="text-xs text-muted-foreground">from {fileName}</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Unique Patterns</CardTitle>
                <BarChart3 className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{uniquePatterns}</div>
                <p className="text-xs text-muted-foreground">aggregated URI patterns</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Avg Latency</CardTitle>
                <Clock className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{avgLatency.toFixed(2)} ms</div>
                <p className="text-xs text-muted-foreground">across all requests</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium">Error Rate</CardTitle>
                <AlertCircle className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {(
                    (aggregatedLogs.reduce((sum, log) => sum + log.status4xx + log.status5xx, 0) / totalRequests) *
                      100 || 0
                  ).toFixed(2)}
                  %
                </div>
                <p className="text-xs text-muted-foreground">4xx + 5xx responses</p>
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="table" className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4 justify-between">
              <TabsList>
                <TabsTrigger value="table">Table View</TabsTrigger>
                <TabsTrigger value="charts">Charts</TabsTrigger>
              </TabsList>
              <div className="flex gap-2">
                <Input
                  placeholder="Search URI patterns..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-64"
                />
                <Button onClick={exportToCSV} variant="outline">
                  <Download className="mr-2 h-4 w-4" />
                  Export CSV
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setLogs([])
                    setAggregatedLogs([])
                    setFileName(null)
                  }}
                >
                  Upload New
                </Button>
              </div>
            </div>

            <TabsContent value="table">
              <Card>
                <CardHeader>
                  <CardTitle>Aggregated Logs</CardTitle>
                  <CardDescription>
                    Showing {filteredLogs.length} of {aggregatedLogs.length} aggregated URI patterns
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="rounded-md border overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="min-w-[300px]">URI Pattern</TableHead>
                          <TableHead className="text-right">Count</TableHead>
                          <TableHead className="text-right">Avg Latency</TableHead>
                          <TableHead className="text-right">Min</TableHead>
                          <TableHead className="text-right">Max</TableHead>
                          <TableHead className="text-center">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredLogs.map((log, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="font-mono text-sm">
                              <div className="max-w-md truncate" title={log.pattern}>
                                {log.pattern}
                              </div>
                              {log.originalUris.length > 0 && (
                                <div
                                  className="text-xs text-muted-foreground mt-1 truncate"
                                  title={log.originalUris[0]}
                                >
                                  e.g., {log.originalUris[0]}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-right font-medium">{log.count.toLocaleString()}</TableCell>
                            <TableCell className="text-right">
                              <span
                                className={
                                  log.avgLatency > 500
                                    ? "text-destructive font-medium"
                                    : log.avgLatency > 100
                                      ? "text-yellow-600 dark:text-yellow-400"
                                      : ""
                                }
                              >
                                {log.avgLatency.toFixed(2)} ms
                              </span>
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground">
                              {log.minLatency.toFixed(2)}
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground">
                              {log.maxLatency.toFixed(2)}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1 justify-center flex-wrap">
                                {log.status200 > 0 && (
                                  <Badge
                                    variant="secondary"
                                    className="bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300"
                                  >
                                    2xx: {log.status200}
                                  </Badge>
                                )}
                                {log.status4xx > 0 && (
                                  <Badge
                                    variant="secondary"
                                    className="bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300"
                                  >
                                    4xx: {log.status4xx}
                                  </Badge>
                                )}
                                {log.status5xx > 0 && <Badge variant="destructive">5xx: {log.status5xx}</Badge>}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="charts">
              <div className="grid gap-6 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Top 10 Endpoints by Request Count</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={topEndpoints} layout="vertical" margin={{ left: 20, right: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis type="number" />
                          <YAxis
                            type="category"
                            dataKey="pattern"
                            width={150}
                            tick={{ fontSize: 10 }}
                            tickFormatter={(value) => (value.length > 25 ? value.slice(0, 25) + "..." : value)}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const data = payload[0].payload as AggregatedLog
                                return (
                                  <div className="bg-popover border rounded-lg p-3 shadow-lg">
                                    <p className="font-mono text-xs mb-2 max-w-xs truncate">{data.pattern}</p>
                                    <p className="text-sm">Count: {data.count.toLocaleString()}</p>
                                    <p className="text-sm">Avg Latency: {data.avgLatency.toFixed(2)} ms</p>
                                  </div>
                                )
                              }
                              return null
                            }}
                          />
                          <Bar dataKey="count" fill="var(--primary)" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Slowest Endpoints by Avg Latency</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={slowestEndpoints} layout="vertical" margin={{ left: 20, right: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis type="number" unit=" ms" />
                          <YAxis
                            type="category"
                            dataKey="pattern"
                            width={150}
                            tick={{ fontSize: 10 }}
                            tickFormatter={(value) => (value.length > 25 ? value.slice(0, 25) + "..." : value)}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const data = payload[0].payload as AggregatedLog
                                return (
                                  <div className="bg-popover border rounded-lg p-3 shadow-lg">
                                    <p className="font-mono text-xs mb-2 max-w-xs truncate">{data.pattern}</p>
                                    <p className="text-sm">Avg Latency: {data.avgLatency.toFixed(2)} ms</p>
                                    <p className="text-sm">Count: {data.count.toLocaleString()}</p>
                                  </div>
                                )
                              }
                              return null
                            }}
                          />
                          <Bar dataKey="avgLatency" fill="var(--chart-3)" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Status Code Distribution</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={statusDistribution}
                            cx="50%"
                            cy="50%"
                            innerRadius={60}
                            outerRadius={100}
                            paddingAngle={2}
                            dataKey="value"
                            label={({ name, percent }) => `${name} (${(percent * 100).toFixed(1)}%)`}
                            labelLine={false}
                          >
                            {statusDistribution.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Latency Distribution</CardTitle>
                    <CardDescription>Categorized by response time</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {[
                        {
                          label: "Fast (< 50ms)",
                          filter: (l: AggregatedLog) => l.avgLatency < 50,
                          color: "bg-green-500",
                        },
                        {
                          label: "Normal (50-200ms)",
                          filter: (l: AggregatedLog) => l.avgLatency >= 50 && l.avgLatency < 200,
                          color: "bg-blue-500",
                        },
                        {
                          label: "Slow (200-500ms)",
                          filter: (l: AggregatedLog) => l.avgLatency >= 200 && l.avgLatency < 500,
                          color: "bg-yellow-500",
                        },
                        {
                          label: "Very Slow (> 500ms)",
                          filter: (l: AggregatedLog) => l.avgLatency >= 500,
                          color: "bg-red-500",
                        },
                      ].map((category) => {
                        const count = aggregatedLogs.filter(category.filter).length
                        const percentage = (count / aggregatedLogs.length) * 100 || 0
                        return (
                          <div key={category.label}>
                            <div className="flex justify-between text-sm mb-1">
                              <span>{category.label}</span>
                              <span className="text-muted-foreground">
                                {count} endpoints ({percentage.toFixed(1)}%)
                              </span>
                            </div>
                            <div className="h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className={`h-full ${category.color} transition-all`}
                                style={{ width: `${percentage}%` }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  )
}
