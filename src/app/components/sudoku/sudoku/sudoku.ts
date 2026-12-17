import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

type Difficulty = 'easy' | 'medium' | 'hard';

interface CellState {
  row: number;
  col: number;
  value: number | null;
  solution: number;
  isGiven: boolean;
  notes: number[];
}

interface HistoryEntry {
  row: number;
  col: number;
  prevValue: number | null;
  prevNotes: number[];
}

interface Petal {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  opacity: number;
  rotate: number;
}

const STORAGE_KEY = 'sakura_sudoku_save_v1';

@Component({
  imports: [RouterLink],
  selector: 'app-sudoku',
  styleUrl: './sudoku.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sudoku.html',
})
export class Sudoku implements OnInit, OnDestroy {

  readonly Math = Math;
  readonly numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  readonly difficulties: Difficulty[] = ['easy', 'medium', 'hard'];

  // Game State Signals
  board = signal<CellState[][]>([]);
  difficulty = signal<Difficulty>('easy');
  selectedPos = signal<{ row: number; col: number } | null>(null);
  notesMode = signal<boolean>(false);
  mistakes = signal<number>(0);
  seconds = signal<number>(0);
  isPaused = signal<boolean>(false);
  isWon = signal<boolean>(false);
  history = signal<HistoryEntry[]>([]);

  // Dev & Debug Panel Signals
  debugOpen = signal<boolean>(false);
  showCoords = signal<boolean>(false);
  autoCheckMistakes = signal<boolean>(true);
  petalsEnabled = signal<boolean>(true);
  customWinNote = signal<string>('You solved it! Redeem for a surprise.');

  // Pre-generated petals for ambient & celebratory shower
  readonly ambientPetals: Petal[] = Array.from({ length: 10 }, (_, i) => ({
    id: i,
    left: (i * 10 + Math.random() * 8) % 98,
    size: 8 + Math.random() * 6,
    duration: 11 + Math.random() * 7,
    delay: -Math.random() * 14,
    drift: (Math.random() > 0.5 ? 1 : -1) * (25 + Math.random() * 35),
    opacity: 0.35 + Math.random() * 0.25,
    rotate: 180 + Math.random() * 240,
  }));

  readonly celebrationPetals: Petal[] = Array.from({ length: 28 }, (_, i) => ({
    id: 100 + i,
    left: Math.random() * 98,
    size: 9 + Math.random() * 8,
    duration: 6 + Math.random() * 5,
    delay: -Math.random() * 6,
    drift: (Math.random() > 0.5 ? 1 : -1) * (35 + Math.random() * 50),
    opacity: 0.65,
    rotate: 220 + Math.random() * 360,
  }));

  activePetals = computed(() => (this.isWon() ? this.celebrationPetals : this.ambientPetals));

  selectedCell = computed(() => {
    const pos = this.selectedPos();
    const grid = this.board();
    if (!pos || !grid.length) return null;
    return grid[pos.row][pos.col];
  });

  formattedTime = computed(() => {
    const total = this.seconds();
    const mins = Math.floor(total / 60).toString().padStart(2, '0');
    const secs = (total % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  });

  remainingCounts = computed(() => {
    const counts: Record<number, number> = { 1: 9, 2: 9, 3: 9, 4: 9, 5: 9, 6: 9, 7: 9, 8: 9, 9: 9 };
    const grid = this.board();
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const val = grid[r][c].value;
        if (val !== null && counts[val] !== undefined) {
          counts[val] = Math.max(0, counts[val] - 1);
        }
      }
    }
    return counts;
  });

  private timerId: number | null = null;
  private keyListener = (e: KeyboardEvent) => this.handleKeyDown(e);

  ngOnInit(): void {
    window.addEventListener('keydown', this.keyListener);
    const loaded = this.loadState();
    if (!loaded) {
      this.startNewGame('easy');
    } else {
      this.startTimer();
    }
  }

  ngOnDestroy(): void {
    window.removeEventListener('keydown', this.keyListener);
    this.stopTimer();
  }

  // --- Timer Management ---
  private startTimer(): void {
    this.stopTimer();
    this.timerId = window.setInterval(() => {
      if (!this.isPaused() && !this.isWon()) {
        this.seconds.update(s => s + 1);
        if (this.seconds() % 5 === 0) {
          this.saveState();
        }
      }
    }, 1000);
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  togglePause(): void {
    if (this.isWon()) return;
    this.isPaused.update(p => !p);
  }

  // --- Core Game Actions ---
  startNewGame(level: Difficulty): void {
    this.difficulty.set(level);
    this.mistakes.set(0);
    this.seconds.set(0);
    this.isPaused.set(false);
    this.isWon.set(false);
    this.history.set([]);
    this.selectedPos.set(null);

    const newGrid = this.generateSudokuBoard(level);
    this.board.set(newGrid);
    this.startTimer();
    this.saveState();
  }

  selectCell(row: number, col: number): void {
    if (this.isPaused() || this.isWon()) return;
    this.selectedPos.set({ row, col });
  }

  inputNumber(num: number): void {
    const pos = this.selectedPos();
    if (!pos || this.isPaused() || this.isWon()) return;

    const currentGrid = this.board();
    const cell = currentGrid[pos.row][pos.col];
    if (cell.isGiven) return;

    this.triggerHaptic();

    // Save history snapshot before modifying
    this.history.update(h => [
      ...h.slice(-49),
      { row: pos.row, col: pos.col, prevValue: cell.value, prevNotes: [...cell.notes] },
    ]);

    const updatedGrid = currentGrid.map((r, ri) =>
      ri === pos.row
        ? r.map((c, ci) => {
            if (ci !== pos.col) return c;
            if (this.notesMode()) {
              const hasNote = c.notes.includes(num);
              const nextNotes = hasNote
                ? c.notes.filter(n => n !== num)
                : [...c.notes, num].sort((a, b) => a - b);
              return { ...c, value: null, notes: nextNotes };
            } else {
              const nextVal = c.value === num ? null : num;
              return { ...c, value: nextVal, notes: [] };
            }
          })
        : r
    );

    if (!this.notesMode()) {
      const updatedCell = updatedGrid[pos.row][pos.col];
      if (
        updatedCell.value !== null &&
        this.autoCheckMistakes() &&
        updatedCell.value !== updatedCell.solution
      ) {
        this.mistakes.update(m => m + 1);
      }
      // Clean matching candidate notes in same row/col/box if correct
      if (updatedCell.value === updatedCell.solution) {
        this.clearPeerNotes(updatedGrid, pos.row, pos.col, updatedCell.value);
      }
    }

    this.board.set(updatedGrid);
    this.checkWin(updatedGrid);
    this.saveState();
  }

  erase(): void {
    const pos = this.selectedPos();
    if (!pos || this.isPaused() || this.isWon()) return;
    const cell = this.board()[pos.row][pos.col];
    if (cell.isGiven || (cell.value === null && cell.notes.length === 0)) return;

    this.history.update(h => [
      ...h.slice(-49),
      { row: pos.row, col: pos.col, prevValue: cell.value, prevNotes: [...cell.notes] },
    ]);

    this.board.update(grid =>
      grid.map((r, ri) =>
        ri === pos.row
          ? r.map((c, ci) => (ci === pos.col ? { ...c, value: null, notes: [] } : c))
          : r
      )
    );
    this.saveState();
  }

  undo(): void {
    if (this.isPaused() || this.isWon()) return;
    const hist = this.history();
    if (!hist.length) return;
    const last = hist[hist.length - 1];
    this.history.set(hist.slice(0, -1));

    this.board.update(grid =>
      grid.map((r, ri) =>
        ri === last.row
          ? r.map((c, ci) =>
              ci === last.col ? { ...c, value: last.prevValue, notes: last.prevNotes } : c
            )
          : r
      )
    );
    this.selectedPos.set({ row: last.row, col: last.col });
    this.saveState();
  }

  useHint(): void {
    if (this.isPaused() || this.isWon()) return;
    const grid = this.board();
    const pos = this.selectedPos();

    let target: CellState | null = null;
    if (pos) {
      const candidate = grid[pos.row][pos.col];
      if (!candidate.isGiven && candidate.value !== candidate.solution) {
        target = candidate;
      }
    }
    if (!target) {
      const empties: CellState[] = [];
      for (const row of grid) {
        for (const c of row) {
          if (!c.isGiven && c.value !== c.solution) empties.push(c);
        }
      }
      if (!empties.length) return;
      target = empties[Math.floor(Math.random() * empties.length)];
    }

    this.triggerHaptic();
    const updatedGrid = grid.map((r, ri) =>
      ri === target!.row
        ? r.map((c, ci) =>
            ci === target!.col ? { ...c, value: c.solution, notes: [] } : c
          )
        : r
    );
    this.clearPeerNotes(updatedGrid, target.row, target.col, target.solution);
    this.selectedPos.set({ row: target.row, col: target.col });
    this.board.set(updatedGrid);
    this.checkWin(updatedGrid);
    this.saveState();
  }

  // --- Dev & Debug Helpers ---
  toggleDebug(): void {
    this.debugOpen.update(v => !v);
  }

  resetMistakes(): void {
    this.mistakes.set(0);
    this.saveState();
  }

  autoFillExceptOne(): void {
    const grid = this.board();
    let skipped = false;
    let lastPos: { row: number; col: number } | null = null;

    const updated = grid.map(r =>
      r.map(c => {
        if (!c.isGiven && c.value !== c.solution && !skipped) {
          skipped = true;
          lastPos = { row: c.row, col: c.col };
          return { ...c, value: null, notes: [] };
        }
        return { ...c, value: c.solution, notes: [] };
      })
    );
    this.isWon.set(false);
    this.board.set(updated);
    if (lastPos) this.selectedPos.set(lastPos);
    this.saveState();
  }

  revealSolution(): void {
    const updated = this.board().map(r =>
      r.map(c => ({ ...c, value: c.solution, notes: [] }))
    );
    this.board.set(updated);
    this.isWon.set(true);
    this.saveState();
  }

  updateCustomNote(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.customWinNote.set(target.value);
    this.saveState();
  }

  // --- Styling Helpers ---
  getCellClasses(cell: CellState): string {
    const classes: string[] = [];
    if (cell.col === 2 || cell.col === 5) classes.push('border-r-thick');
    if (cell.row === 2 || cell.row === 5) classes.push('border-b-thick');
    if (cell.col === 8) classes.push('border-r-none');
    if (cell.row === 8) classes.push('border-b-none');

    const sel = this.selectedCell();
    const isSelected = sel !== null && sel.row === cell.row && sel.col === cell.col;
    const isSameBox =
      sel !== null &&
      Math.floor(sel.row / 3) === Math.floor(cell.row / 3) &&
      Math.floor(sel.col / 3) === Math.floor(cell.col / 3);
    const isPeer = sel !== null && (sel.row === cell.row || sel.col === cell.col || isSameBox);
    const isSameValue = sel !== null && sel.value !== null && cell.value === sel.value;
    const isError =
      this.autoCheckMistakes() &&
      !cell.isGiven &&
      cell.value !== null &&
      cell.value !== cell.solution;

    if (isSelected) {
      classes.push('bg-[#F8C8D4]');
    } else if (isError) {
      classes.push('bg-[#FDE2E4]');
    } else if (isSameValue) {
      classes.push('bg-[#FDE4CF]');
    } else if (isPeer) {
      classes.push('bg-[#FCE7EC]');
    } else {
      classes.push('bg-white hover:bg-[#FFF7F8]');
    }
    return classes.join(' ');
  }

  getCellTextClass(cell: CellState): string {
    if (cell.isGiven) return 'text-[#3D2C35]';
    if (this.autoCheckMistakes() && cell.value !== cell.solution) {
      return 'text-[#D94E5A]';
    }
    return 'text-[#C04D6B]';
  }

  // --- Logic Helpers ---
  private checkWin(grid: CellState[][]): void {
    const complete = grid.every(row => row.every(c => c.value === c.solution));
    if (complete) {
      this.isWon.set(true);
      this.triggerHaptic();
    }
  }

  private clearPeerNotes(grid: CellState[][], row: number, col: number, num: number): void {
    const boxR = Math.floor(row / 3) * 3;
    const boxC = Math.floor(col / 3) * 3;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const sameBox = r >= boxR && r < boxR + 3 && c >= boxC && c < boxC + 3;
        if (r === row || c === col || sameBox) {
          if (grid[r][c].notes.includes(num)) {
            grid[r][c] = { ...grid[r][c], notes: grid[r][c].notes.filter(n => n !== num) };
          }
        }
      }
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (this.debugOpen() && document.activeElement?.tagName === 'INPUT') return;
    if (e.key >= '1' && e.key <= '9') {
      this.inputNumber(parseInt(e.key, 10));
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      this.erase();
    } else if (e.key.toLowerCase() === 'n') {
      this.notesMode.update(m => !m);
    } else if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) {
      this.undo();
    }
  }

  private triggerHaptic(): void {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(10);
    }
  }

  // --- Built-in Backtracking Sudoku Generator ---
  private generateSudokuBoard(level: Difficulty): CellState[][] {
    const solution = Array.from({ length: 9 }, () => Array(9).fill(0));
    this.fillGrid(solution);

    const removals = level === 'easy' ? 36 : level === 'medium' ? 46 : 54;
    const puzzle = solution.map(row => [...row]);

    const positions = Array.from({ length: 81 }, (_, i) => i);
    this.shuffle(positions);

    for (let i = 0; i < removals; i++) {
      const idx = positions[i];
      const r = Math.floor(idx / 9);
      const c = idx % 9;
      puzzle[r][c] = 0;
    }

    return Array.from({ length: 9 }, (_, r) =>
      Array.from({ length: 9 }, (_, c) => ({
        row: r,
        col: c,
        value: puzzle[r][c] === 0 ? null : puzzle[r][c],
        solution: solution[r][c],
        isGiven: puzzle[r][c] !== 0,
        notes: [],
      }))
    );
  }

  private fillGrid(grid: number[][]): boolean {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (grid[r][c] === 0) {
          const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
          this.shuffle(nums);
          for (const n of nums) {
            if (this.isSafe(grid, r, c, n)) {
              grid[r][c] = n;
              if (this.fillGrid(grid)) return true;
              grid[r][c] = 0;
            }
          }
          return false;
        }
      }
    }
    return true;
  }

  private isSafe(grid: number[][], row: number, col: number, num: number): boolean {
    for (let i = 0; i < 9; i++) {
      if (grid[row][i] === num || grid[i][col] === num) return false;
    }
    const br = Math.floor(row / 3) * 3;
    const bc = Math.floor(col / 3) * 3;
    for (let r = br; r < br + 3; r++) {
      for (let c = bc; c < bc + 3; c++) {
        if (grid[r][c] === num) return false;
      }
    }
    return true;
  }

  private shuffle<T>(arr: T[]): void {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  // --- LocalStorage Persistence ---
  private saveState(): void {
    try {
      const payload = {
        board: this.board(),
        difficulty: this.difficulty(),
        mistakes: this.mistakes(),
        seconds: this.seconds(),
        isWon: this.isWon(),
        customWinNote: this.customWinNote(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadState(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!Array.isArray(data.board) || data.board.length !== 9) return false;
      this.board.set(data.board);
      this.difficulty.set(data.difficulty ?? 'easy');
      this.mistakes.set(data.mistakes ?? 0);
      this.seconds.set(data.seconds ?? 0);
      this.isWon.set(Boolean(data.isWon));
      if (typeof data.customWinNote === 'string') {
        this.customWinNote.set(data.customWinNote);
      }
      return true;
    } catch {
      return false;
    }
  }
}