import { useMemo, useState } from 'react';
import { useImportWorkbook } from '@/hooks/useImportWorkbook';
import { commitProjects, planProjectImport, type ProjectImportMode } from '@/store/commitProjects';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useProjectsStore } from '@/store/useProjectsStore';
import { parseProjectRows } from '@/excel/importProjects';
import { HelpCircle, Info, Upload } from 'lucide-react';
import { toast } from 'sonner';

type Props = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  externalFile?: File | null;
};

type ImportPlan = ReturnType<typeof planProjectImport>;

export function ProjectImportDialog({
  open: externalOpen,
  onOpenChange,
  externalFile,
}: Props = {}) {
  const { t } = useTranslation('app');
  const [internalOpen, setInternalOpen] = useState(false);
  const [selection, setSelection] = useState<{ plan: ImportPlan; mode: ProjectImportMode } | null>(
    null,
  );
  const isControlled = externalOpen !== undefined;
  const open = isControlled ? externalOpen : internalOpen;
  const setOpen = (v: boolean) => {
    if (!v) setSelection(null);
    if (isControlled) onOpenChange?.(v);
    else setInternalOpen(v);
  };
  const projects = useProjectsStore((s) => s.projects);
  const {
    rows,
    workbook,
    fileName,
    sheetName,
    setSheetName: handleSheetChange,
    fileRef,
    handleFile,
    loading,
  } = useImportWorkbook(open, externalFile);
  const result = useMemo(() => (rows ? parseProjectRows(rows) : null), [rows]);
  const plan = useMemo(() => {
    if (!result?.projects.length || result.missingColumns.length || result.errors.length)
      return null;
    return planProjectImport(result.projects, projects);
  }, [result, projects]);
  // Never carry an overwrite decision over to a different file, sheet or round snapshot.
  const mode = selection?.plan === plan ? selection.mode : plan?.matches.length ? null : 'append';
  const canImport = !loading && plan !== null && !plan.ambiguous.length && mode !== null;

  function handleConfirm() {
    if (!canImport) return;
    commitProjects(plan.resolve(mode));
    toast.success(t(`projects.import.success.${mode}`, { count: plan.newCount }));
    setOpen(false);
  }

  const sheetNames = workbook?.SheetNames ?? [];
  const showSheetPicker = sheetNames.length > 1;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <DialogTrigger asChild>
          <Button variant="outline">
            <Upload className="size-4 mr-2" />
            {t('projects.importExcel')}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t('projects.import.title')}
            <ProjectImportHelp />
          </DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                // Picking the same file after an edit must fire another change event.
                e.currentTarget.value = '';
                if (f) void handleFile(f);
              }}
            />
            <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4 mr-2" />
              {t('common.chooseFile')}
            </Button>
            {fileName && <p className="text-sm">{t('projects.import.fileLabel', { fileName })}</p>}
          </div>

          {!fileName && (
            <div className="rounded-lg border bg-muted/30 p-3">
              <ProjectImportHelpContent />
            </div>
          )}

          {showSheetPicker && (
            <div className="grid gap-1.5">
              <label className="text-sm font-medium">
                {t('projects.import.sheetLabel', { count: sheetNames.length })}
              </label>
              <Select value={sheetName} onValueChange={handleSheetChange}>
                <SelectTrigger
                  aria-label={t('projects.import.sheetLabel', { count: sheetNames.length })}
                  className="w-full sm:w-72"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sheetNames.map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t('projects.import.sheetHint')}</p>
            </div>
          )}

          {loading && <p role="status">{t('common.loadingFile')}</p>}
          {!!result?.errors.length && (
            <p role="alert" className="text-sm text-destructive">
              {t('import.fixErrors')}
            </p>
          )}
          {result && result.missingColumns.length > 0 && (
            <div className="text-sm text-destructive">
              <p>
                {t(
                  showSheetPicker
                    ? 'projects.import.missingColumnsSheet'
                    : 'projects.import.missingColumnsFile',
                )}
              </p>
              <ul className="list-disc pl-5">
                {result.missingColumns.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <p className="mt-2 text-muted-foreground">{t('projects.import.expectedColumns')}</p>
            </div>
          )}
          {result && result.missingColumns.length === 0 && (
            <>
              <p className="text-sm">
                {t('projects.import.foundPrefix')} <strong>{result.projects.length}</strong>{' '}
                {t('projects.import.validRow', { count: result.projects.length })}
                {result.errors.length > 0 && (
                  <>
                    , <strong className="text-destructive">{result.errors.length}</strong>{' '}
                    {t('projects.import.errorsWarnings')}
                  </>
                )}
              </p>
              {result.errors.length > 0 && (
                <div className="max-h-48 overflow-y-auto border rounded p-2 text-xs">
                  {result.errors.map((e, i) => (
                    <div key={i}>
                      {t('projects.import.rowPrefix', { row: e.rowIndex + 1 })}{' '}
                      {t(`projects.import.errors.${e.code}`, e.values)}
                    </div>
                  ))}
                </div>
              )}
              {plan && projects.length > 0 && (
                <ProjectImportOptions
                  plan={plan}
                  mode={mode}
                  onSelect={(mode) => setSelection({ plan, mode })}
                />
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!canImport}
            variant={mode === 'replace' ? 'destructive' : 'default'}
            onClick={handleConfirm}
          >
            {canImport
              ? t(`projects.import.confirm.${mode}`, { count: plan.newCount })
              : t('projects.import.chooseAction')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ProjectImportOptions({
  plan,
  mode,
  onSelect,
}: {
  plan: ImportPlan;
  mode: ProjectImportMode | null;
  onSelect: (mode: ProjectImportMode) => void;
}) {
  const { t } = useTranslation('app');
  const { matches, newCount, removedOnReplace, ambiguous } = plan;
  if (ambiguous.length) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('projects.import.ambiguous', { names: ambiguous.join(' · ') })}
      </p>
    );
  }
  const options: ProjectImportMode[] = [];
  if (matches.length) options.push('merge');
  if (newCount) options.push('append');
  options.push('replace');

  return (
    <>
      {matches.length > 0 && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md bg-secondary p-3 text-sm text-secondary-foreground"
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0">
            <p className="font-medium">{t('projects.import.matches', { count: matches.length })}</p>
            <p className="max-h-20 overflow-y-auto">{matches.join(' · ')}</p>
          </div>
        </div>
      )}
      <fieldset className="min-w-0 space-y-2 text-sm">
        <legend className="font-medium">{t('projects.import.modeLabel')}</legend>
        {options.map((option) => (
          <label
            key={option}
            className="flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2 hover:border-primary/50 has-[:checked]:border-primary has-[:checked]:bg-secondary/50"
          >
            <input
              type="radio"
              name="project-import-mode"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={mode === option}
              onChange={() => onSelect(option)}
            />
            <span>
              <span className="block font-medium">{t(`projects.import.mode.${option}`)}</span>
              <span className="block text-sm leading-snug text-muted-foreground">
                {t(`projects.import.hint.${option}`, { count: newCount })}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {mode === 'replace' && removedOnReplace.length > 0 && (
        <div role="alert" className="space-y-1 rounded-md border border-destructive/40 p-3 text-sm">
          <p className="font-medium text-destructive">
            {t('projects.import.removals', { count: removedOnReplace.length })}
          </p>
          <p className="max-h-20 overflow-y-auto">{removedOnReplace.join(' · ')}</p>
          <p>{t('projects.import.removalEffects')}</p>
        </div>
      )}
    </>
  );
}

function ProjectImportHelp() {
  const { t } = useTranslation('app');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex text-muted-foreground hover:text-foreground"
          title={t('projects.import.help.buttonTitle')}
          aria-label={t('projects.import.help.ariaLabel')}
        >
          <HelpCircle className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[28rem] max-h-[70vh] overflow-y-auto p-4">
        <ProjectImportHelpContent />
      </PopoverContent>
    </Popover>
  );
}

function ProjectImportHelpContent() {
  const { t } = useTranslation('app');
  return (
    <div className="space-y-3 text-xs">
      <div>
        <div className="font-medium text-sm">{t('projects.import.help.heading')}</div>
        <p className="text-muted-foreground mt-1">{t('projects.import.help.intro')}</p>
      </div>

      <div>
        <div className="font-medium mb-1">{t('projects.import.help.requiredHeading')}</div>
        <table className="w-full table-fixed [&_td:first-child]:w-1/3 [&_th:first-child]:w-1/3">
          <thead>
            <tr className="text-muted-foreground">
              <th className="text-left font-normal">{t('projects.import.help.columnHeader')}</th>
              <th className="text-left font-normal">
                {t('projects.import.help.acceptedNamesHeader')}
              </th>
            </tr>
          </thead>
          <tbody className="font-mono text-[11px]">
            <tr>
              <td className="pr-2 align-top">{t('projects.import.help.columns.name')}</td>
              <td>Name · Projekt · Project · Titel · Bezeichnung</td>
            </tr>
            <tr>
              <td className="pr-2 align-top">{t('projects.import.help.columns.grades')}</td>
              <td>Jahrgänge · Jahrgang · Grades · Stufen</td>
            </tr>
            <tr>
              <td className="pr-2 align-top">{t('projects.import.help.columns.max')}</td>
              <td>Max · Maximum · Max-Kapazität · Obergrenze</td>
            </tr>
            <tr>
              <td className="pr-2 align-top">{t('projects.import.help.columns.target')}</td>
              <td>Soll · Ziel · Target · Soll-Kapazität</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div>
        <div className="font-medium mb-1">{t('projects.import.help.optionalHeading')}</div>
        <table className="w-full table-fixed [&_td:first-child]:w-1/3 [&_th:first-child]:w-1/3">
          <tbody className="font-mono text-[11px]">
            <tr>
              <td className="pr-2 align-top">{t('projects.import.help.columns.description')}</td>
              <td>Beschreibung · Description · Info · Details</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div>
        <div className="font-medium mb-1">{t('projects.import.help.gradeFormatHeading')}</div>
        <p className="text-muted-foreground">{t('projects.import.help.gradeFormatIntro')}</p>
        <ul className="font-mono text-[11px] mt-1 space-y-0.5">
          <li>5-7 · 5–7 · 5—7 &nbsp;({t('projects.import.help.range')})</li>
          <li>5,6,7 · 5;6;7 · 5 6 7 &nbsp;({t('projects.import.help.list')})</li>
          <li>[5,6,7] &nbsp;({t('projects.import.help.brackets')})</li>
        </ul>
      </div>

      <div>
        <div className="font-medium mb-1">{t('projects.import.help.exampleHeading')}</div>
        <pre className="rounded border bg-background p-2 text-[10px] leading-relaxed overflow-x-auto">
          {t('projects.import.help.example')}
        </pre>
      </div>

      <div>
        <div className="font-medium mb-1">{t('projects.import.help.rulesHeading')}</div>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>{t('projects.import.help.rule1')}</li>
          <li>{t('projects.import.help.rule2')}</li>
          <li>{t('projects.import.help.rule3')}</li>
          <li>{t('projects.import.help.rule4')}</li>
        </ul>
      </div>
    </div>
  );
}
