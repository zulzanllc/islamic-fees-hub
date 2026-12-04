import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Clock, Save, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { formatPKR } from "@/lib/currency";
import { getProratedMonthlyAmount } from "@/lib/proration";
import { getEffectiveTeacherMonthlySalary } from "@/lib/teacherSalary";
import { useTeachers, useTeacherSalarySettings, useTeacherShortHours } from "@/store/useTeacherStore";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Draft = {
  shortMinutes: string;
  notes: string;
};

export default function TeacherShortHours() {
  const { teachers } = useTeachers();
  const { settings } = useTeacherSalarySettings();
  const { shortHours, loading, saveShortHours, deleteShortHours } = useTeacherShortHours();
  const { permissions } = useAuth();
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [selectedTeacher, setSelectedTeacher] = useState("all");
  const [teacherSearch, setTeacherSearch] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const activeTeachers = useMemo(
    () => teachers.filter((teacher) => teacher.status === "active"),
    [teachers]
  );

  const shortHoursByTeacher = useMemo(() => {
    const map = new Map<string, (typeof shortHours)[number]>();
    shortHours
      .filter((entry) => entry.month === selectedMonth)
      .forEach((entry) => map.set(entry.teacherId, entry));
    return map;
  }, [shortHours, selectedMonth]);

  useEffect(() => {
    const nextDrafts: Record<string, Draft> = {};
    activeTeachers.forEach((teacher) => {
      const existing = shortHoursByTeacher.get(teacher.id);
      nextDrafts[teacher.id] = {
        shortMinutes: existing?.shortMinutes ? String(existing.shortMinutes) : "",
        notes: existing?.notes ?? "",
      };
    });
    setDrafts(nextDrafts);
  }, [activeTeachers, shortHoursByTeacher]);

  const teacherSelectOptions = useMemo(() => {
    const query = teacherSearch.trim().toLowerCase();
    if (!query) return activeTeachers;
    return activeTeachers.filter((teacher) =>
      teacher.name.toLowerCase().includes(query) ||
      teacher.contact.toLowerCase().includes(query) ||
      teacher.cnic.toLowerCase().includes(query)
    );
  }, [activeTeachers, teacherSearch]);

  const filteredTeachers = useMemo(() => {
    if (selectedTeacher === "all") return activeTeachers;
    return activeTeachers.filter((teacher) => teacher.id === selectedTeacher);
  }, [activeTeachers, selectedTeacher]);

  const getBaseSalary = (teacher: (typeof teachers)[number]) =>
    getProratedMonthlyAmount(
      getEffectiveTeacherMonthlySalary(
        teacher.monthlySalary,
        teacher.joiningDate,
        selectedMonth,
        settings.annualIncrementPercentage
      ),
      teacher.joiningDate,
      selectedMonth
    );

  const updateDraft = (teacherId: string, updates: Partial<Draft>) => {
    setDrafts((current) => ({
      ...current,
      [teacherId]: {
        shortMinutes: "",
        notes: "",
        ...current[teacherId],
        ...updates,
      },
    }));
  };

  const handleSave = async (teacher: (typeof teachers)[number]) => {
    const draft = drafts[teacher.id] ?? { shortMinutes: "", notes: "" };
    const shortMinutes = Math.max(0, Math.round(Number(draft.shortMinutes) || 0));
    if (shortMinutes < 0) {
      toast.error("Short minutes cannot be negative");
      return;
    }
    const deductionAmount = Math.round(shortMinutes * (teacher.perMinuteSalary || 0));
    const error = await saveShortHours({
      teacherId: teacher.id,
      month: selectedMonth,
      shortMinutes,
      deductionAmount,
      notes: draft.notes,
    });
    if (error) {
      toast.error("Failed to save short hours");
      return;
    }
    toast.success(`Short hours saved for ${teacher.name}`);
  };

  const handleClear = async (teacherId: string) => {
    const existing = shortHoursByTeacher.get(teacherId);
    if (!existing) {
      updateDraft(teacherId, { shortMinutes: "", notes: "" });
      return;
    }
    const error = await deleteShortHours(existing.id);
    if (error) {
      toast.error("Failed to clear short hours");
      return;
    }
    toast.success("Short hours cleared");
  };

  const totals = filteredTeachers.reduce(
    (sum, teacher) => {
      const draft = drafts[teacher.id];
      const shortMinutes = Math.max(0, Math.round(Number(draft?.shortMinutes) || 0));
      return {
        shortMinutes: sum.shortMinutes + shortMinutes,
        deduction: sum.deduction + Math.round(shortMinutes * (teacher.perMinuteSalary || 0)),
      };
    },
    { shortMinutes: 0, deduction: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Short Hours</h1>
          <p className="text-sm text-muted-foreground">Manage monthly teacher time deductions</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Month</Label>
            <Input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="w-[170px]" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Teacher</Label>
            <Select
              value={selectedTeacher}
              onValueChange={(value) => {
                setSelectedTeacher(value);
                setTeacherSearch("");
              }}
            >
              <SelectTrigger className="w-[240px]">
                <SelectValue placeholder="All Teachers" />
              </SelectTrigger>
              <SelectContent>
                <div className="sticky top-0 z-10 bg-popover p-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      value={teacherSearch}
                      onChange={(event) => setTeacherSearch(event.target.value)}
                      onKeyDown={(event) => event.stopPropagation()}
                      placeholder="Search teacher..."
                      className="h-9 pl-8"
                    />
                  </div>
                </div>
                <SelectItem value="all">All Teachers</SelectItem>
                {teacherSelectOptions.length === 0 && (
                  <p className="text-sm text-muted-foreground p-2 text-center">No teachers found.</p>
                )}
                {teacherSelectOptions.map((teacher) => (
                  <SelectItem key={teacher.id} value={teacher.id}>{teacher.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Teachers Shown</CardTitle>
            <Clock className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{filteredTeachers.length}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Short Minutes</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{totals.shortMinutes}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Total Deduction</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-destructive">{formatPKR(totals.deduction)}</div></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Teacher Short Hours - {selectedMonth}</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-8">Loading...</p>
          ) : filteredTeachers.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No teachers found.</p>
          ) : (
            <div className="max-h-[70vh] overflow-auto rounded-md border">
              <Table>
                <TableHeader className="bg-background shadow-sm [&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:bg-background">
                  <TableRow>
                    <TableHead>S.No</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead>Monthly Salary</TableHead>
                    <TableHead>Per Min.</TableHead>
                    <TableHead>Total Working Min.</TableHead>
                    <TableHead>Short Min.</TableHead>
                    <TableHead>Short Hours</TableHead>
                    <TableHead>Deduction</TableHead>
                    <TableHead>Net After Ded.</TableHead>
                    <TableHead>Notes</TableHead>
                    {permissions.canEditSalaries && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTeachers.map((teacher, index) => {
                    const baseSalary = getBaseSalary(teacher);
                    const perMinuteSalary = teacher.perMinuteSalary || 0;
                    const totalWorkingMinutes = perMinuteSalary > 0 ? Math.round(baseSalary / perMinuteSalary) : 0;
                    const draft = drafts[teacher.id] ?? { shortMinutes: "", notes: "" };
                    const shortMinutes = Math.max(0, Math.round(Number(draft.shortMinutes) || 0));
                    const deduction = Math.round(shortMinutes * perMinuteSalary);
                    const netAfterDeduction = Math.max(0, baseSalary - deduction);

                    return (
                      <TableRow key={teacher.id}>
                        <TableCell className="text-xs text-muted-foreground font-mono">{index + 1}</TableCell>
                        <TableCell>
                          <p className="font-medium">{teacher.name}</p>
                          <p className="text-xs text-muted-foreground">{teacher.cnic}</p>
                        </TableCell>
                        <TableCell>{formatPKR(baseSalary)}</TableCell>
                        <TableCell>{perMinuteSalary > 0 ? formatPKR(perMinuteSalary) : "-"}</TableCell>
                        <TableCell>{totalWorkingMinutes > 0 ? totalWorkingMinutes : "-"}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min={0}
                            value={draft.shortMinutes}
                            onChange={(event) => updateDraft(teacher.id, { shortMinutes: event.target.value })}
                            disabled={!permissions.canEditSalaries}
                            className="w-28"
                          />
                        </TableCell>
                        <TableCell>{shortMinutes > 0 ? (shortMinutes / 60).toFixed(2) : "-"}</TableCell>
                        <TableCell className="text-destructive">{deduction > 0 ? formatPKR(deduction) : "-"}</TableCell>
                        <TableCell className="font-medium text-primary">{formatPKR(netAfterDeduction)}</TableCell>
                        <TableCell>
                          <Input
                            value={draft.notes}
                            onChange={(event) => updateDraft(teacher.id, { notes: event.target.value })}
                            disabled={!permissions.canEditSalaries}
                            placeholder="Optional"
                            className="min-w-[160px]"
                          />
                        </TableCell>
                        {permissions.canEditSalaries && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon" onClick={() => handleSave(teacher)} title="Save">
                                <Save className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => handleClear(teacher.id)} title="Clear" className="text-destructive hover:text-destructive">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
