import { useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { CashBookCustomer } from "./types";

export function CashBookCustomerFilter({ id, value, onChange, customers }: {
  id: string; value: string; onChange: (value: string) => void; customers: CashBookCustomer[];
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const changeOpen = (next: boolean) => { if (next) setSearch(""); setOpen(next); };
  const select = (next: string) => { onChange(next); changeOpen(false); };
  return <Popover open={open} onOpenChange={changeOpen}>
    <PopoverTrigger asChild>
      <Button id={id} variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal"
        onKeyDown={event => { if (["Enter", " ", "ArrowDown"].includes(event.key)) { event.preventDefault(); changeOpen(true); } }}>
        <span className="truncate" dir="auto">{value === "all" ? "All Customers" : customers.find(customer => customer.id === value)?.name || "Select customer"}</span>
        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0"
      onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}>
      <Command filter={(value, query, keywords) => (keywords ?? [value]).some(name => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) ? 1 : 0}>
        <CommandInput ref={input} value={search} onValueChange={setSearch} placeholder="Search customer name..." aria-label="Search customer name" />
        <CommandList>
          <CommandEmpty>No customers found.</CommandEmpty>
          <CommandGroup>
            <CommandItem value="all" keywords={["All Customers"]} onSelect={() => select("all")}><Check className={`mr-2 h-4 w-4 ${value === "all" ? "opacity-100" : "opacity-0"}`} />All Customers</CommandItem>
            {customers.map(customer => <CommandItem key={customer.id} value={customer.id} keywords={[customer.name]} onSelect={() => select(customer.id)}>
              <Check className={`mr-2 h-4 w-4 ${value === customer.id ? "opacity-100" : "opacity-0"}`} /><span dir="auto">{customer.name}</span>
            </CommandItem>)}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>;
}
