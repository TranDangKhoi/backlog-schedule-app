import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { TableCell, TableRow } from '@/components/ui/table'

/** Placeholders shown while data loads, so the page never flashes "empty" or zero values. */

export function DashboardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading dashboard">
      <div className="mb-6 grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index}>
            <CardHeader className="gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-16" />
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <CardSkeleton className="lg:col-span-3" rows={3} />
        <CardSkeleton className="lg:col-span-2" rows={7} rowClassName="h-5" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <CardSkeleton rows={3} />
        <CardSkeleton rows={3} />
      </div>
    </div>
  )
}

export function CardSkeleton({
  className,
  rows = 3,
  rowClassName = 'h-12',
}: {
  className?: string
  rows?: number
  rowClassName?: string
}) {
  return (
    <Card className={className}>
      <CardHeader className="gap-2">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-48" />
      </CardHeader>
      <CardContent className="grid gap-2">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className={rowClassName} />
        ))}
      </CardContent>
    </Card>
  )
}

export function TableRowsSkeleton({
  rows = 5,
  cols: columnCount,
}: {
  rows?: number
  cols: number
}) {
  return Array.from({ length: rows }, (_row, rowIndex) => (
    <TableRow key={rowIndex}>
      {Array.from({ length: columnCount }, (_column, columnIndex) => (
        <TableCell key={columnIndex}>
          {columnIndex === 0 ? (
            <div className="flex items-center gap-3">
              <Skeleton className="size-12.5 rounded-md" />
              <div className="grid gap-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ) : (
            <Skeleton className="h-4 w-16" />
          )}
        </TableCell>
      ))}
    </TableRow>
  ))
}

export function GameDetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading game">
      <Skeleton className="mb-4 h-7 w-24" />
      <div className="mb-6 flex items-start gap-4">
        <Skeleton className="h-24 w-52 rounded-lg" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-36" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <CardSkeleton rows={3} rowClassName="h-5" />
        <CardSkeleton className="lg:col-span-2" rows={2} rowClassName="h-16" />
      </div>
    </div>
  )
}
