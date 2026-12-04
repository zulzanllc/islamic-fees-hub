import * as React from "react";
import { ChevronDown, Columns3 } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface TableColumn {
  key: string;
  label: string;
  index: number;
}

interface TableProps extends React.HTMLAttributes<HTMLTableElement> {
  columnVisibility?: boolean;
  columnVisibilityKey?: string;
}

const Table = React.forwardRef<HTMLTableElement, TableProps>(
  ({ className, columnVisibility = true, columnVisibilityKey, children, ...props }, forwardedRef) => {
    const tableRef = React.useRef<HTMLTableElement | null>(null);
    const scopeId = React.useId().replace(/:/g, "");
    const columnSignatureRef = React.useRef("");
    const [columns, setColumns] = React.useState<TableColumn[]>([]);
    const [hiddenColumnKeys, setHiddenColumnKeys] = React.useState<string[]>([]);

    const setTableRef = React.useCallback((node: HTMLTableElement | null) => {
      tableRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    }, [forwardedRef]);

    const getStorageKey = React.useCallback((nextColumns: TableColumn[]) => {
      if (columnVisibilityKey) return `table-columns:${columnVisibilityKey}`;
      const page = typeof window === "undefined" ? "page" : window.location.pathname;
      return `table-columns:${page}:${nextColumns.map((column) => column.key).join("|")}`;
    }, [columnVisibilityKey]);

    React.useLayoutEffect(() => {
      if (!columnVisibility || !tableRef.current) return;

      const occurrences = new Map<string, number>();
      const nextColumns = Array.from(tableRef.current.querySelectorAll(":scope > thead > tr:first-child > th"))
        .map((header, index) => {
          const label = header.textContent?.replace(/\s+/g, " ").trim() || `Column ${index + 1}`;
          const occurrence = (occurrences.get(label) ?? 0) + 1;
          occurrences.set(label, occurrence);
          return { key: `${label}#${occurrence}`, label, index };
        });
      const signature = nextColumns.map((column) => column.key).join("|");
      if (signature === columnSignatureRef.current) return;

      columnSignatureRef.current = signature;
      setColumns(nextColumns);
      try {
        const stored = JSON.parse(localStorage.getItem(getStorageKey(nextColumns)) ?? "[]");
        const validKeys = new Set(nextColumns.map((column) => column.key));
        setHiddenColumnKeys(Array.isArray(stored) ? stored.filter((key) => validKeys.has(key)) : []);
      } catch {
        setHiddenColumnKeys([]);
      }
    }, [children, columnVisibility, getStorageKey]);

    const updateHiddenColumns = (nextHiddenColumns: string[]) => {
      setHiddenColumnKeys(nextHiddenColumns);
      try {
        localStorage.setItem(getStorageKey(columns), JSON.stringify(nextHiddenColumns));
      } catch {
        // Keep the current session preference when browser storage is unavailable.
      }
    };

    const toggleColumn = (columnKey: string) => {
      const isHidden = hiddenColumnKeys.includes(columnKey);
      if (!isHidden && columns.length - hiddenColumnKeys.length === 1) return;
      updateHiddenColumns(
        isHidden
          ? hiddenColumnKeys.filter((key) => key !== columnKey)
          : [...hiddenColumnKeys, columnKey]
      );
    };

    const hiddenIndexes = columns
      .filter((column) => hiddenColumnKeys.includes(column.key))
      .map((column) => column.index + 1);
    const visibilityRules = [
      ...hiddenIndexes.map((index) =>
        `table[data-column-table="${scopeId}"] > thead > tr > th:nth-child(${index}),` +
        `table[data-column-table="${scopeId}"] > tbody > tr > td:nth-child(${index}),` +
        `table[data-column-table="${scopeId}"] > tfoot > tr > td:nth-child(${index}){display:none;}`
      ),
      hiddenIndexes.length > 0
        ? `table[data-column-table="${scopeId}"] > tbody > tr > td[colspan]{display:table-cell!important;}`
        : "",
    ].filter(Boolean).join("\n");

    return (
      <div className="relative w-full min-w-0" data-table-visibility={scopeId}>
        {columnVisibility && columns.length > 0 && (
          <div className="flex justify-end px-1 pb-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="gap-2">
                  <Columns3 className="h-4 w-4" />
                  Columns
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-[240px] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">Visible columns</p>
                  {hiddenColumnKeys.length > 0 && (
                    <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => updateHiddenColumns([])}>
                      Show all
                    </Button>
                  )}
                </div>
                <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
                  {columns.map((column) => {
                    const checked = !hiddenColumnKeys.includes(column.key);
                    return (
                      <label key={column.key} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                        <Checkbox
                          checked={checked}
                          disabled={checked && columns.length - hiddenColumnKeys.length === 1}
                          onCheckedChange={() => toggleColumn(column.key)}
                        />
                        <span className="truncate">{column.label}</span>
                      </label>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}
        {visibilityRules && <style>{visibilityRules}</style>}
        <div className="relative w-full max-h-[70vh] overflow-auto rounded-md">
          <table
            ref={setTableRef}
            data-column-table={scopeId}
            className={cn("w-full caption-bottom text-sm", className)}
            {...props}
          >
            {children}
          </table>
        </div>
      </div>
    );
  },
);
Table.displayName = "Table";

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead
      ref={ref}
      className={cn(
        "bg-background shadow-sm [&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:bg-background [&_tr]:border-b",
        className,
      )}
      {...props}
    />
  ),
);
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn("[&_tr:last-child]:border-0", className)} {...props} />
  ),
);
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tfoot ref={ref} className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)} {...props} />
  ),
);
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr
      ref={ref}
      className={cn("border-b transition-colors data-[state=selected]:bg-muted hover:bg-muted/50", className)}
      {...props}
    />
  ),
);
TableRow.displayName = "TableRow";

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <th
      ref={ref}
      className={cn(
        "h-12 px-4 text-left align-middle font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className,
      )}
      {...props}
    />
  ),
);
TableHead.displayName = "TableHead";

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn("p-4 align-middle [&:has([role=checkbox])]:pr-0", className)} {...props} />
  ),
);
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  ({ className, ...props }, ref) => (
    <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
  ),
);
TableCaption.displayName = "TableCaption";

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
