import { Grid, Table } from "antd";
import type { TableProps } from "antd";
import type { ColumnType } from "antd/es/table";
import styles from "./record-table.module.css";

export type RecordColumn<T> = ColumnType<T> & { title: string };

// Keep the same cells, action handlers and pagination when rows stack on phones.
export function RecordTable<T extends object>({ columns, scroll, ...props }:
  Omit<TableProps<T>, "columns"> & { columns: RecordColumn<T>[] }) {
  const compact = Grid.useBreakpoint().md === false;
  const visibleColumns = compact ? columns.map(column => ({
    ...column,
    fixed: undefined,
    width: undefined,
    onCell: (record: T, index?: number) => {
      const cell = column.onCell?.(record, index);
      return {
        ...cell,
        className: [cell?.className, styles.field].filter(Boolean).join(" "),
        "data-label": column.title,
      };
    },
  })) : columns;
  return <Table<T> {...props} columns={visibleColumns} scroll={compact ? undefined : scroll}
    className={[props.className, compact && styles.cards].filter(Boolean).join(" ")} />;
}
