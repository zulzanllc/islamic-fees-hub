import { useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import type { LoanStudent } from "./model";
export function StudentLoanPicker({ id, students, value, onChange, includeAll = false, disabled = false }: {
    id: string;
    students: LoanStudent[];
    value: string;
    onChange: (id: string) => void;
    includeAll?: boolean;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const selected = students.find(student => student.id === value);
    function changeOpen(next: boolean) {
        if (next)
            setSearch("");
        setOpen(next);
    }
    function choose(next: string) {
        onChange(next);
        setOpen(false);
    }
    return <Popover open={open} onOpenChange={changeOpen}>
    <PopoverTrigger asChild>
      <Button id={id} type="button" disabled={disabled} variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
        <span className="min-w-0 flex-1 truncate text-left" dir="auto">{value === "all" ? "All Students" : selected ? `${selected.name} · ${selected.student_code || selected.class_name}` : "Select student"}</span>
        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50"/>
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0" onOpenAutoFocus={event => {
        event.preventDefault();
        input.current?.focus();
    }}>
      <Command filter={(item, query, keywords) => (keywords ?? [item]).join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ? 1 : 0}>
        <CommandInput ref={input} value={search} onValueChange={setSearch} placeholder="Search student name, code or class…"/>
        <CommandList>
          <CommandEmpty>No students found.</CommandEmpty>
          <CommandGroup>
            {includeAll && <CommandItem value="all" keywords={["All Students"]} onSelect={() => choose("all")}>All Students</CommandItem>}
            {students.map(student => <CommandItem key={student.id} value={student.id} keywords={[student.name, student.student_code, student.class_name]} onSelect={() => choose(student.id)}>
              <Check className={`mr-2 h-4 w-4 shrink-0 ${value === student.id ? "opacity-100" : "opacity-0"}`}/>
              <span className="min-w-0">
        <span dir="auto" className="block">{student.name}</span>
        <span className="block text-xs text-muted-foreground">{student.student_code} · {student.class_name}{student.status !== "active" ? ` · ${student.status}` : ""}</span>
        </span>
            </CommandItem>)}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
