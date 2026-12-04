import { DateInput } from "@/components/DateInput";
import { formatPortalDate } from "@/lib/formatDate";
import { useMemo, useState, useRef } from "react";
import { useStudents, usePayments, useFeeStructures } from "@/store/useStore";
import { Student } from "@/types";
import { useClasses } from "@/hooks/useClasses";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Columns3, Plus, Search, Pencil, Trash2, Download, Eye } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { downloadCSV } from "@/lib/exportCsv";
import { formatPKR } from "@/lib/currency";
import { validatePersonName } from "@/lib/personNames";
import { format } from "date-fns";
import StudentCsvImport from "@/components/StudentCsvImport";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { getStudentPendingFeeBalance, getStudentTotalPendingFees } from "@/lib/studentPendingFees";

type StudentForm = {
  name: string;
  guardianName: string;
  contact: string;
  classGrade: string;
  enrollmentDate: string;
  leavingDate: string;
  status: "active" | "inactive";
  studentCode: string;
  monthlyFee: string;
  openingDueAmount: string;
};

const emptyForm: StudentForm = {
  name: "",
  guardianName: "",
  contact: "",
  classGrade: "",
  enrollmentDate: format(new Date(), "yyyy-MM-dd"),
  leavingDate: "",
  status: "active",
  studentCode: "",
  monthlyFee: "",
  openingDueAmount: "0",
};

type StudentSortKey =
  | "serial"
  | "studentCode"
  | "name"
  | "guardianName"
  | "classGrade"
  | "monthlyFee"
  | "pendingFees"
  | "totalPendingFees"
  | "contact"
  | "enrollmentDate"
  | "leavingDate"
  | "status";

type SortDirection = "asc" | "desc";
type StudentTableColumn = StudentSortKey | "actions";

const studentTableColumns: { key: StudentTableColumn; label: string }[] = [
  { key: "serial", label: "S.No" },
  { key: "studentCode", label: "Code" },
  { key: "name", label: "Name" },
  { key: "guardianName", label: "Guardian" },
  { key: "classGrade", label: "Class" },
  { key: "monthlyFee", label: "Monthly Fee" },
  { key: "pendingFees", label: "Pending Fees" },
  { key: "contact", label: "Contact" },
  { key: "enrollmentDate", label: "Joining Date" },
  { key: "leavingDate", label: "Leaving Date" },
  { key: "status", label: "Status" },
  { key: "actions", label: "Actions" },
];

const defaultStudentTableColumns = studentTableColumns.map(({ key }) => key);
const studentTableColumnsStorageKey = "students-table-visible-columns";

interface SortableTableHeadProps {
  label: string;
  column: StudentSortKey;
  sortKey: StudentSortKey;
  sortDirection: SortDirection;
  onSort: (column: StudentSortKey) => void;
  className?: string;
}

function SortableTableHead({ label, column, sortKey, sortDirection, onSort, className }: SortableTableHeadProps) {
  const isActive = sortKey === column;
  const SortIcon = !isActive ? ArrowUpDown : sortDirection === "asc" ? ArrowUp : ArrowDown;

  return (
    <TableHead className={className} aria-sort={isActive ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 w-full justify-start gap-1 px-0 text-xs font-medium text-muted-foreground whitespace-nowrap"
        onClick={() => onSort(column)}
        title={`Sort ${label} ${isActive && sortDirection === "asc" ? "descending" : "ascending"}`}
      >
        {label}
        <SortIcon className="h-3.5 w-3.5 shrink-0" />
      </Button>
    </TableHead>
  );
}

export default function Students() {
  const { students, addStudent, bulkAddStudents, updateStudent, deleteStudent, bulkDeleteStudents } = useStudents();
  const { payments } = usePayments();
  const { fees } = useFeeStructures();
  const { classNames } = useClasses();
  const { permissions, isAdmin } = useAuth();
  const [search, setSearch] = useState("");
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [savingPerson, setSavingPerson] = useState(false);
  const savingPersonRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<StudentForm>(emptyForm);
  const [classSearch, setClassSearch] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [sortKey, setSortKey] = useState<StudentSortKey>("serial");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
  const [visibleColumns, setVisibleColumns] = useState<StudentTableColumn[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(studentTableColumnsStorageKey) ?? "null");
      if (!Array.isArray(stored)) return defaultStudentTableColumns;
      const validColumns = stored.filter((column): column is StudentTableColumn =>
        defaultStudentTableColumns.includes(column as StudentTableColumn)
      );
      return validColumns.length > 0 ? validColumns : defaultStudentTableColumns;
    } catch {
      return defaultStudentTableColumns;
    }
  });
  const navigate = useNavigate();
  const canBulkDeleteStudents = isAdmin;
  const isColumnVisible = (column: StudentTableColumn) => visibleColumns.includes(column);

  const updateVisibleColumns = (columns: StudentTableColumn[]) => {
    setVisibleColumns(columns);
    try {
      localStorage.setItem(studentTableColumnsStorageKey, JSON.stringify(columns));
    } catch {
      // Keep the current session preference when browser storage is unavailable.
    }
  };

  const toggleColumnVisibility = (column: StudentTableColumn) => {
    if (isColumnVisible(column)) {
      if (visibleColumns.length === 1) return;
      updateVisibleColumns(visibleColumns.filter((visibleColumn) => visibleColumn !== column));
      return;
    }
    updateVisibleColumns(defaultStudentTableColumns.filter(
      (availableColumn) => availableColumn === column || visibleColumns.includes(availableColumn)
    ));
  };

  const filtered = useMemo(() => students.filter((s) => {
    const q = search.toLowerCase();
    const matchSearch =
      s.name.toLowerCase().includes(q) ||
      s.guardianName.toLowerCase().includes(q) ||
      s.contact.toLowerCase().includes(q) ||
      s.studentCode.toLowerCase().includes(q);
    const matchClass = selectedClasses.length === 0 || selectedClasses.includes(s.classGrade);
    return matchSearch && matchClass;
  }), [students, search, selectedClasses]);

  const totalPendingFeesByStudent = useMemo(
    () => new Map(students.map((student) => [
      student.id,
      getStudentTotalPendingFees(student, payments, fees),
    ])),
    [students, payments, fees]
  );

  const handleSort = (column: StudentSortKey) => {
    if (sortKey === column) {
      setSortDirection((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortKey(column);
    setSortDirection("asc");
  };

  const sortedStudents = useMemo(() => {
    const originalOrder = new Map(students.map((student, index) => [student.id, index]));

    const getSortValue = (student: Student): string | number | null => {
      switch (sortKey) {
        case "serial":
          return originalOrder.get(student.id) ?? 0;
        case "monthlyFee":
          return student.monthlyFee ?? 0;
        case "pendingFees":
          return getStudentPendingFeeBalance(student, payments);
        case "totalPendingFees":
          return totalPendingFeesByStudent.get(student.id) ?? 0;
        case "leavingDate":
          return student.leavingDate || null;
        default:
          return student[sortKey];
      }
    };

    return [...filtered].sort((a, b) => {
      const aValue = getSortValue(a);
      const bValue = getSortValue(b);
      const aBlank = aValue === null || aValue === "";
      const bBlank = bValue === null || bValue === "";

      if (aBlank && !bBlank) return 1;
      if (!aBlank && bBlank) return -1;

      const comparison =
        typeof aValue === "number" && typeof bValue === "number"
          ? aValue - bValue
          : String(aValue ?? "").localeCompare(String(bValue ?? ""), undefined, {
              numeric: true,
              sensitivity: "base",
            });

      if (comparison !== 0) return sortDirection === "asc" ? comparison : -comparison;
      return (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0);
    });
  }, [filtered, students, payments, totalPendingFeesByStudent, sortKey, sortDirection]);

  const toggleClassFilter = (className: string) => {
    setSelectedClasses((current) =>
      current.includes(className)
        ? current.filter((selected) => selected !== className)
        : [...current, className]
    );
  };

  const classFilterLabel =
    selectedClasses.length === 0
      ? "All Classes"
      : selectedClasses.length === 1
        ? selectedClasses[0]
        : `${selectedClasses.length} classes selected`;

  const filteredClassNames = useMemo(() => {
    const query = classSearch.trim().toLowerCase();
    if (!query) return classNames;
    return classNames.filter((className) => className.toLowerCase().includes(query));
  }, [classNames, classSearch]);

  const filteredIds = sortedStudents.map((student) => student.id);
  const selectedFilteredIds = selectedStudentIds.filter((id) => filteredIds.includes(id));
  const allFilteredSelected = filteredIds.length > 0 && selectedFilteredIds.length === filteredIds.length;
  const someFilteredSelected = selectedFilteredIds.length > 0 && !allFilteredSelected;

  const toggleStudentSelection = (id: string) => {
    setSelectedStudentIds((current) =>
      current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]
    );
  };

  const toggleAllFilteredStudents = () => {
    setSelectedStudentIds((current) => {
      if (allFilteredSelected) {
        return current.filter((id) => !filteredIds.includes(id));
      }
      return Array.from(new Set([...current, ...filteredIds]));
    });
  };

  const handleSubmit = async () => {
    if (savingPersonRef.current || !form.name || !form.classGrade) return;
    const nameError = validatePersonName(form.name, students, "student", editingId ?? undefined);
    if (nameError) { toast.error(nameError.message); return; }
    const monthlyFee = parseFloat(form.monthlyFee) || 0;
    if (monthlyFee <= 0) {
      toast.error("Monthly fee is required for each student");
      return;
    }
    const openingDueAmount = form.openingDueAmount === "" ? 0 : Number(form.openingDueAmount);
    if (!Number.isFinite(openingDueAmount) || openingDueAmount < 0) {
      toast.error("Pending fees must be a valid amount");
      return;
    }
    savingPersonRef.current = true; setSavingPerson(true);
    try {
      if (editingId) await updateStudent(editingId, { ...form, monthlyFee, openingDueAmount });
      else await addStudent({ ...form, monthlyFee, openingDueAmount });
      setForm(emptyForm); setEditingId(null); setDialogOpen(false);
    } catch (error: any) {
      toast.error(error?.message || "Student could not be saved. Please try again.");
    } finally { savingPersonRef.current = false; setSavingPerson(false); }
  };

  const handleEdit = (student: Student) => {
    setEditingId(student.id);
    setForm({
      name: student.name,
      guardianName: student.guardianName,
      contact: student.contact,
      classGrade: student.classGrade,
      enrollmentDate: student.enrollmentDate,
      leavingDate: student.leavingDate ?? "",
      status: student.status,
      studentCode: student.studentCode,
      monthlyFee: student.monthlyFee ? String(student.monthlyFee) : "",
      openingDueAmount: String(student.openingDueAmount ?? 0),
    });
    setDialogOpen(true);
  };

  const handleDelete = (id: string) => {
    if (window.confirm("Are you sure you want to delete this student?")) {
      deleteStudent(id);
      setSelectedStudentIds((current) => current.filter((selectedId) => selectedId !== id));
    }
  };

  const handleBulkDelete = async () => {
    if (!canBulkDeleteStudents) {
      toast.error("Only admins can bulk delete students");
      return;
    }
    if (selectedStudentIds.length === 0) return;
    const confirmed = window.confirm(
      `Are you sure you want to delete ${selectedStudentIds.length} selected student${selectedStudentIds.length === 1 ? "" : "s"}? This action cannot be undone.`
    );
    if (!confirmed) return;

    const error = await bulkDeleteStudents(selectedStudentIds);
    if (error) {
      toast.error("Failed to delete selected students");
      return;
    }
    toast.success(`Deleted ${selectedStudentIds.length} student${selectedStudentIds.length === 1 ? "" : "s"}`);
    setSelectedStudentIds([]);
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Students</h1>
          <p className="text-sm text-muted-foreground">
            Manage student enrollment
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          {canBulkDeleteStudents && selectedStudentIds.length > 0 && (
            <Button size="sm" variant="destructive" onClick={handleBulkDelete}>
              <Trash2 className="h-4 w-4 mr-1" /> Delete Selected ({selectedStudentIds.length})
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const headers = ["S.No", "Code", "Name", "Guardian", "Class", "Monthly Fee", "Pending Fees", "Total Pending Fees", "Contact", "Joining Date", "Leaving Date", "Status"];
              const rows = sortedStudents.map((s, index) => [String(sortKey === "serial" && sortDirection === "desc" ? sortedStudents.length - index : index + 1), s.studentCode, s.name, s.guardianName, s.classGrade, String(s.monthlyFee), String(getStudentPendingFeeBalance(s, payments)), String(totalPendingFeesByStudent.get(s.id) ?? 0), s.contact, s.enrollmentDate, s.leavingDate ?? "", s.status]);
              downloadCSV("students.csv", headers, rows, {
                delimiter: "\t",
                encoding: "utf-16le",
              });
            }}
          >
            <Download className="h-4 w-4 mr-1" /> Export CSV
          </Button>
          {permissions.canEditStudents && <StudentCsvImport onImport={bulkAddStudents} />}
          <Dialog
            open={dialogOpen}
            onOpenChange={(open) => {
              if (savingPersonRef.current) return;
              setDialogOpen(open);
              if (!open) {
                setEditingId(null);
                setForm(emptyForm);
                setClassSearch("");
              }
            }}
          >
            {permissions.canEditStudents && (
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4 mr-1" /> Add Student
                </Button>
              </DialogTrigger>
            )}
            <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {editingId ? "Edit Student" : "Add Student"}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div>
                <Label>Student Code <span className="text-xs text-muted-foreground">(leave blank to auto-generate)</span></Label>
                <Input
                  value={form.studentCode}
                  onChange={(e) => setForm({ ...form, studentCode: e.target.value })}
                  placeholder="e.g. STU-001"
                />
              </div>
              <div>
                <Label htmlFor="student-person-name">Full Name *</Label>
                <Input
                  id="student-person-name" value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Student name"
                />
              </div>
              <div>
                <Label>Guardian Name</Label>
                <Input
                  value={form.guardianName}
                  onChange={(e) =>
                    setForm({ ...form, guardianName: e.target.value })
                  }
                  placeholder="Father/Guardian name"
                />
              </div>
              <div>
                <Label>Contact</Label>
                <Input
                  value={form.contact}
                  onChange={(e) =>
                    setForm({ ...form, contact: e.target.value })
                  }
                  placeholder="Phone number"
                />
              </div>
              <div>
                <Label>Class/Grade *</Label>
                <Select
                  value={form.classGrade}
                  onValueChange={(v) => {
                    setForm({ ...form, classGrade: v });
                    setClassSearch("");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select class" />
                  </SelectTrigger>
                  <SelectContent>
                    <div className="sticky top-0 z-10 bg-popover p-2">
                      <div className="relative">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                          value={classSearch}
                          onChange={(e) => setClassSearch(e.target.value)}
                          onKeyDown={(e) => e.stopPropagation()}
                          placeholder="Search class..."
                          className="h-9 pl-8"
                        />
                      </div>
                    </div>
                    {classNames.length === 0 && (
                      <p className="text-sm text-muted-foreground p-2 text-center">No classes found.</p>
                    )}
                    {classNames.length > 0 && filteredClassNames.length === 0 && (
                      <p className="text-sm text-muted-foreground p-2 text-center">No classes found.</p>
                    )}
                    {filteredClassNames.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Joining Date</Label>
                <DateInput
                  value={form.enrollmentDate}
                  onChange={(e) =>
                    setForm({ ...form, enrollmentDate: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Monthly Tuition Fee (PKR) *</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.monthlyFee}
                  onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })}
                  placeholder="e.g. 2000"
                />
              </div>
              <div>
                <Label>Pending Fees (PKR)</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.openingDueAmount}
                  onChange={(e) => setForm({ ...form, openingDueAmount: e.target.value })}
                  placeholder="e.g. 16000"
                />
              </div>
              <div>
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as "active" | "inactive", leavingDate: v === "active" ? "" : form.leavingDate })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive (Left)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.status === "inactive" && (
                <div>
                  <Label>Leaving Date</Label>
                  <DateInput
                    value={form.leavingDate}
                    min={form.enrollmentDate}
                    onChange={(e) => setForm({ ...form, leavingDate: e.target.value })}
                  />
                </div>
              )}
              <Button onClick={handleSubmit} className="w-full" disabled={savingPerson}>
                {editingId ? "Update" : "Add"} Student
              </Button>
            </div>
          </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by name, code, guardian or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="w-full justify-between sm:w-[220px]">
              <span className="truncate">{classFilterLabel}</span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[260px] p-3">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Filter by class</p>
                {selectedClasses.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setSelectedClasses([])}
                  >
                    Clear
                  </Button>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {classNames.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No classes found.</p>
                ) : (
                  classNames.map((className) => (
                    <label
                      key={className}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                    >
                      <Checkbox
                        checked={selectedClasses.includes(className)}
                        onCheckedChange={() => toggleClassFilter(className)}
                      />
                      <span>{className}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" className="w-full justify-between sm:w-auto">
              <span className="flex items-center gap-2">
                <Columns3 className="h-4 w-4" />
                Columns
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[240px] p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Visible columns</p>
              {visibleColumns.length < defaultStudentTableColumns.length && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => updateVisibleColumns(defaultStudentTableColumns)}
                >
                  Show all
                </Button>
              )}
            </div>
            <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
              {studentTableColumns.map((column) => {
                const checked = isColumnVisible(column.key);
                return (
                  <label
                    key={column.key}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      checked={checked}
                      disabled={checked && visibleColumns.length === 1}
                      onCheckedChange={() => toggleColumnVisibility(column.key)}
                    />
                    <span>{column.label}</span>
                  </label>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <Card className="min-w-0 overflow-hidden">
        <CardContent className="min-w-0 p-0">
          <Table
            columnVisibility={false}
            className="table-fixed [&_th]:h-10 [&_th]:px-2 [&_td]:px-2 [&_td]:py-2"
            style={{ minWidth: `${Math.max(520, visibleColumns.length * 105 + (canBulkDeleteStudents ? 40 : 0))}px` }}
          >
            <TableHeader>
              <TableRow>
                {canBulkDeleteStudents && (
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allFilteredSelected ? true : someFilteredSelected ? "indeterminate" : false}
                      onCheckedChange={toggleAllFilteredStudents}
                      aria-label="Select all students"
                    />
                  </TableHead>
                )}
                {isColumnVisible("serial") && <SortableTableHead className="w-14" label="S.No" column="serial" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("studentCode") && <SortableTableHead className="w-24" label="Code" column="studentCode" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("name") && <SortableTableHead className="w-32" label="Name" column="name" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("guardianName") && <SortableTableHead className="w-32" label="Guardian" column="guardianName" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("classGrade") && <SortableTableHead className="w-24" label="Class" column="classGrade" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("monthlyFee") && <SortableTableHead className="w-28" label="Monthly Fee" column="monthlyFee" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("pendingFees") && <SortableTableHead className="w-28" label="Pending Fees" column="pendingFees" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("totalPendingFees") && <SortableTableHead className="w-32" label="Total Pending Fees" column="totalPendingFees" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("contact") && <SortableTableHead className="w-28" label="Contact" column="contact" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("enrollmentDate") && <SortableTableHead className="w-28" label="Joining Date" column="enrollmentDate" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("leavingDate") && <SortableTableHead className="w-28" label="Leaving Date" column="leavingDate" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("status") && <SortableTableHead className="w-20" label="Status" column="status" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />}
                {isColumnVisible("actions") && <TableHead className="w-28 text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedStudents.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={visibleColumns.length + (canBulkDeleteStudents ? 1 : 0)} className="text-center py-8 text-muted-foreground">
                    No students found.
                  </TableCell>
                </TableRow>
              ) : (
                sortedStudents.map((s, index) => (
                  <TableRow key={s.id}>
                    {canBulkDeleteStudents && (
                      <TableCell>
                        <Checkbox
                          checked={selectedStudentIds.includes(s.id)}
                          onCheckedChange={() => toggleStudentSelection(s.id)}
                          aria-label={`Select ${s.name}`}
                        />
                      </TableCell>
                    )}
                    {isColumnVisible("serial") && <TableCell className="whitespace-nowrap text-xs font-mono text-muted-foreground">{sortKey === "serial" && sortDirection === "desc" ? sortedStudents.length - index : index + 1}</TableCell>}
                    {isColumnVisible("studentCode") && <TableCell className="truncate whitespace-nowrap text-xs font-mono text-muted-foreground" title={s.studentCode}>{s.studentCode}</TableCell>}
                    {isColumnVisible("name") && <TableCell className="break-words font-medium leading-5" title={s.name}>{s.name}</TableCell>}
                    {isColumnVisible("guardianName") && <TableCell className="break-words leading-5" title={s.guardianName}>{s.guardianName}</TableCell>}
                    {isColumnVisible("classGrade") && <TableCell className="break-words leading-5" title={s.classGrade}>{s.classGrade}</TableCell>}
                    {isColumnVisible("monthlyFee") && <TableCell className="whitespace-nowrap">{s.monthlyFee ? formatPKR(s.monthlyFee) : "-"}</TableCell>}
                    {isColumnVisible("pendingFees") && <TableCell className="whitespace-nowrap">{getStudentPendingFeeBalance(s, payments) > 0 ? formatPKR(getStudentPendingFeeBalance(s, payments)) : "-"}</TableCell>}
                    {isColumnVisible("totalPendingFees") && <TableCell className="whitespace-nowrap font-medium">{(totalPendingFeesByStudent.get(s.id) ?? 0) > 0 ? formatPKR(totalPendingFeesByStudent.get(s.id) ?? 0) : "-"}</TableCell>}
                    {isColumnVisible("contact") && <TableCell className="truncate whitespace-nowrap" title={s.contact}>{s.contact}</TableCell>}
                    {isColumnVisible("enrollmentDate") && <TableCell className="whitespace-nowrap">{formatPortalDate(s.enrollmentDate)}</TableCell>}
                    {isColumnVisible("leavingDate") && <TableCell className="whitespace-nowrap">{formatPortalDate(s.leavingDate, "-")}</TableCell>}
                    {isColumnVisible("status") && <TableCell>
                      <Badge
                        variant={s.status === "active" ? "default" : "secondary"}
                      >
                        {s.status}
                      </Badge>
                    </TableCell>}
                    {isColumnVisible("actions") && <TableCell className="whitespace-nowrap text-right [&_button]:h-8 [&_button]:w-8">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => navigate(`/students/${s.id}`)}
                        title="View Details"
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                      {permissions.canEditStudents && (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleEdit(s)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDelete(s.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </TableCell>}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
