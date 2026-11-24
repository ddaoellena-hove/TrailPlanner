import { Button, Card, Disclosure, Input, Label, Tabs } from '@heroui/react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { LabeledSelect } from '@/components/HikeSelects';
import { CheckControl } from '@/components/ToggleControls';
import { EXPENSE_LABELS, tripBudget } from '../../shared/budget';
import { checklistSuggestions } from '../../shared/checklist';
import type { Expense, Trip } from '../../shared/schema';

const euros = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

function BudgetTab({ trip, onSave }: { trip: Trip; onSave: (trip: Trip) => void }) {
  const budget = tripBudget(trip);
  const expenses = trip.expenses ?? [];
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<Expense['category']>('energy');

  const add = (event: FormEvent) => {
    event.preventDefault();
    const expense = {
      id: crypto.randomUUID(),
      label: label.trim() || EXPENSE_LABELS[category],
      amount: Number(amount),
      category,
    };
    onSave({ ...trip, expenses: [...expenses, expense] });
    setLabel('');
    setAmount('');
  };

  return (
    <div className="grid gap-3">
      <p className="font-mono text-lg font-semibold">{euros.format(budget.total)}</p>
      {budget.byCategory.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {budget.byCategory.map((line) => (
            <li key={line.category} className="flex justify-between gap-3">
              <span>{EXPENSE_LABELS[line.category]}</span>
              <span className="font-mono">{euros.format(line.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      {budget.nightsWithoutPrice > 0 && (
        <p className="text-sm text-muted">
          {budget.nightsWithoutPrice > 1
            ? `${budget.nightsWithoutPrice} nuits sans prix`
            : 'Une nuit sans prix'}{' '}
          : renseignez le prix dans la fiche de l'hébergement.
        </p>
      )}
      {expenses.length > 0 && (
        <ul className="grid gap-1 border-t pt-2 text-sm">
          {expenses.map((expense) => (
            <li key={expense.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate">{expense.label}</span>
              <span className="flex shrink-0 items-center gap-1 tabular-nums">
                {euros.format(expense.amount)}
                <Button
                  variant="ghost"
                  isIconOnly
                  className="size-7"
                  aria-label={`Supprimer ${expense.label}`}
                  onPress={() =>
                    onSave({
                      ...trip,
                      expenses: expenses.filter(({ id }) => id !== expense.id),
                    })
                  }
                >
                  <Trash2 aria-hidden />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid grid-cols-2 gap-2 border-t pt-3">
        <LabeledSelect
          id="expense-category"
          label="Poste"
          value={category}
          options={EXPENSE_LABELS}
          onChange={setCategory}
        />
        <div className="grid gap-1.5">
          <Label htmlFor="expense-amount">Montant (€)</Label>
          <Input
            id="expense-amount"
            type="number"
            min={0}
            step="any"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <div className="col-span-2 flex items-end gap-2">
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="expense-label">Libellé</Label>
            <Input
              id="expense-label"
              placeholder="Péage A43"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            <Plus aria-hidden />
            Ajouter
          </Button>
        </div>
      </form>
    </div>
  );
}

function ChecklistTab({ trip, onSave }: { trip: Trip; onSave: (trip: Trip) => void }) {
  const items = trip.checklist ?? [];
  const suggestions = checklistSuggestions(trip);
  const [label, setLabel] = useState('');

  const add = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    onSave({
      ...trip,
      checklist: [...items, { id: crypto.randomUUID(), label: trimmed, done: false }],
    });
    setLabel('');
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted tabular-nums">
        {items.filter(({ done }) => done).length} sur {items.length} fait
      </p>
      {suggestions.length > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onPress={() => onSave({ ...trip, checklist: [...items, ...suggestions] })}
        >
          <Plus aria-hidden />
          Ajouter {suggestions.length} suggestions
        </Button>
      )}
      {items.length > 0 && (
        <ul className="grid gap-1.5 text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <CheckControl
                id={`check-${item.id}`}
                isSelected={item.done}
                onChange={(checked) =>
                  onSave({
                    ...trip,
                    checklist: items.map((candidate) =>
                      candidate.id === item.id
                        ? { ...candidate, done: checked }
                        : candidate,
                    ),
                  })
                }
              />
              <Label htmlFor={`check-${item.id}`} className="min-w-0 flex-1 font-normal">
                {item.label}
              </Label>
              <Button
                variant="ghost"
                isIconOnly
                className="size-7"
                aria-label={`Retirer ${item.label}`}
                onPress={() =>
                  onSave({
                    ...trip,
                    checklist: items.filter(({ id }) => id !== item.id),
                  })
                }
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex gap-2">
        <Input
          aria-label="Nouvelle tâche"
          placeholder="Nouvelle tâche"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Button type="submit" variant="outline" isIconOnly aria-label="Ajouter la tâche">
          <Plus aria-hidden />
        </Button>
      </form>
    </div>
  );
}

export function PreparationPanel({ trip, onSave }: { trip: Trip; onSave: (trip: Trip) => void }) {
  return (
    <Card>
      <Disclosure>
        <Disclosure.Heading>
          <Button slot="trigger" variant="ghost" className="group h-auto w-full justify-between rounded-none px-0 text-left">
            <Card.Header className="flex-1">
              <Card.Title className="text-base">Préparation</Card.Title>
            </Card.Header>
            <ChevronDown
              className="mr-6 size-4 text-muted transition-transform group-aria-expanded:rotate-180"
              aria-hidden
            />
          </Button>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Card.Content>
            <Tabs defaultSelectedKey="budget">
              <Tabs.ListContainer>
                <Tabs.List aria-label="Préparation du voyage">
                  <Tabs.Tab id="budget">
                    Budget
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="checklist">
                    Checklist
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
              <Tabs.Panel id="budget">
                <BudgetTab trip={trip} onSave={onSave} />
              </Tabs.Panel>
              <Tabs.Panel id="checklist">
                <ChecklistTab trip={trip} onSave={onSave} />
              </Tabs.Panel>
            </Tabs>
          </Card.Content>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );
}
