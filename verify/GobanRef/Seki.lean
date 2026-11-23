import GobanRef
import GobanRef.Spec
import GobanRef.Group
import GobanRef.Score

/-!
# Seki in the count

What marking a group seki does to the count (`GobanRef.Score`):

* `seki_area_unchanged`: under area rules, marking a group seki leaves both scores unchanged.
* `seki_territory_never_raises`: under territory rules, it never raises either score.
* `seki_changes_only_touching`: under either rules, the only points it changes are empty points
  in regions that touch the group.
* `seki_stone_counted`: a seki stone is never taken off as dead, so it is never a prisoner,
  and it counts as a living stone.

`count_total` and `score_count_total` in `GobanRef.Score` show every point is still counted
exactly once, whatever the statuses.

A group is any set of points `g`; "marking it seki" changes those points' status to seki and
leaves the rest alone. None of them may be dead already: changing dead stones to seki would
put them back on the board, which is `markGroup` changing a dead group's status, not marking
a living group seki.
-/

namespace GobanRef.Seki

open GobanRef Spec Score Group

/-- The statuses after the players mark the points `g` picks as seki. -/
def markSeki (s : Settings) (g : Point → Bool) : Settings :=
  { s with status := fun p => if g p then .seki else s.status p }

/-! ## Helpers -/

@[simp] theorem area_beq_territory : (Rules.area == Rules.territory) = false := rfl
@[simp] theorem territory_beq_territory : (Rules.territory == Rules.territory) = true := rfl

theorem mem_points {size : Nat} {p : Point} (h : p ∈ points size) : InBounds size p := by
  simp only [points, List.mem_map, List.mem_range] at h
  obtain ⟨i, hi, rfl⟩ := h
  have hpos : 0 < size := by
    rcases Nat.eq_zero_or_pos size with h0 | h0
    · subst h0; simp at hi
    · exact h0
  exact ⟨Nat.mod_lt _ hpos, by rw [Nat.div_lt_iff_lt_mul hpos]; exact hi⟩

/-- Taking stones off other points leaves a point as it was. -/
theorem cell_removePoints {size : Nat} {p : Point} (hp : InBounds size p) :
    ∀ (l : List Point) (cells : Array (Option Color)), (∀ q ∈ l, InBounds size q ∧ q ≠ p) →
      cell (removePoints size cells l) (index size p) = cell cells (index size p)
  | [], cells, _ => rfl
  | q :: rest, cells, hl => by
    have hq := hl q (List.mem_cons_self ..)
    have hne : index size q ≠ index size p := fun e => hq.2 (index_inj hq.1 hp e)
    have ih := cell_removePoints hp rest (cells.setIfInBounds (index size q) none)
      (fun r hr => hl r (List.mem_cons_of_mem q hr))
    simp only [removePoints, List.foldl_cons] at ih ⊢
    rw [ih]
    simp only [cell, Array.getElem?_setIfInBounds_ne hne]

theorem deadPoints_markSeki (size : Nat) (s : Settings) (g : Point → Bool)
    (hg : ∀ p, g p = true → s.status p ≠ .dead) :
    deadPoints size (markSeki s g) = deadPoints size s := by
  unfold deadPoints markSeki
  apply List.filter_congr
  intro p _
  by_cases h : g p = true
  · have := hg p h
    cases hs : s.status p <;> simp_all <;> rfl
  · simp [h]

theorem aliveCells_markSeki (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (hg : ∀ p, g p = true → s.status p ≠ .dead) :
    aliveCells size cells (markSeki s g) = aliveCells size cells s := by
  simp only [aliveCells, deadPoints_markSeki size s g hg]

theorem prisoners_markSeki (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (hg : ∀ p, g p = true → s.status p ≠ .dead) (c : Color) :
    prisoners size cells (markSeki s g) c = prisoners size cells s c := by
  simp only [prisoners, deadPoints_markSeki size s g hg]
  rfl

/-- Marking more seki only makes more regions touch a seki group. -/
theorem touchesSeki_markSeki (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (region : List Point) (h : touchesSeki size cells s region = true) :
    touchesSeki size cells (markSeki s g) region = true := by
  simp only [touchesSeki, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at h ⊢
  obtain ⟨q, hq, r, hr, hstone, hseki⟩ := h
  refine ⟨q, hq, r, hr, hstone, ?_⟩
  simp only [markSeki]
  split <;> simp_all

/-- Two neutral rules that agree on a point's region give it the same kind. -/
theorem kindAt_congr {size : Nat} {cells : Array (Option Color)} {N N' : List Point → Bool} {p : Point}
    (h : N (emptyRegion size cells p) = N' (emptyRegion size cells p)) :
    kindAt size cells N p = kindAt size cells N' p := by
  simp only [kindAt, owner, h]

/-- A region that counts for nobody under one rule and not under a weaker one can't give territory. -/
theorem kindAt_territory_mono {size : Nat} {cells : Array (Option Color)} {N N' : List Point → Bool}
    (hN : ∀ r, N r = true → N' r = true) {p : Point} {c : Color}
    (h : kindAt size cells N' p = .territory c) : kindAt size cells N p = .territory c := by
  by_cases hr' : N' (emptyRegion size cells p) = true
  · -- The region counts for nobody under `N'`, so the point isn't territory there.
    exfalso
    revert h
    simp only [kindAt, owner, hr', if_true]
    cases cell cells (index size p) <;> simp
  · have hr : N (emptyRegion size cells p) = N' (emptyRegion size cells p) := by
      cases hx : N (emptyRegion size cells p)
      · simp_all
      · exact absurd (hN _ hx) hr'
    rw [kindAt_congr hr]
    exact h

theorem tally_territoryBlack (f : Point → Kind) : ∀ (l : List Point) (c : Count),
    (tally f l c).territoryBlack = c.territoryBlack + l.countP (fun p => f p == .territory .black)
  | [], c => by simp [tally]
  | p :: rest, c => by
    rw [tally, tally_territoryBlack f rest, List.countP_cons]
    cases h : f p with
    | stone col => cases col <;> simp [Count.add, h]
    | territory col => cases col <;> simp [Count.add, h] <;> omega
    | neutral => simp [Count.add, h]

theorem tally_territoryWhite (f : Point → Kind) : ∀ (l : List Point) (c : Count),
    (tally f l c).territoryWhite = c.territoryWhite + l.countP (fun p => f p == .territory .white)
  | [], c => by simp [tally]
  | p :: rest, c => by
    rw [tally, tally_territoryWhite f rest, List.countP_cons]
    cases h : f p with
    | stone col => cases col <;> simp [Count.add, h]
    | territory col => cases col <;> simp [Count.add, h] <;> omega
    | neutral => simp [Count.add, h]

/-- A weaker neutral rule counts no more territory for either side. -/
theorem count_territory_mono {size : Nat} {cells : Array (Option Color)} {N N' : List Point → Bool}
    (hN : ∀ r, N r = true → N' r = true) :
    (count size cells N').territoryBlack ≤ (count size cells N).territoryBlack ∧
    (count size cells N').territoryWhite ≤ (count size cells N).territoryWhite := by
  simp only [count, tally_territoryBlack, tally_territoryWhite]
  constructor <;> (apply Nat.add_le_add_left; apply List.countP_mono_left; intro p _ hp)
  · simp only [beq_iff_eq] at hp ⊢; exact kindAt_territory_mono hN hp
  · simp only [beq_iff_eq] at hp ⊢; exact kindAt_territory_mono hN hp

/-! ## The theorems -/

/-- Under area rules, marking a group seki leaves both scores unchanged. -/
theorem seki_area_unchanged (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (h : s.rules = .area) (hg : ∀ p, g p = true → s.status p ≠ .dead) :
    (score size cells (markSeki s g)).black2 = (score size cells s).black2 ∧
    (score size cells (markSeki s g)).white2 = (score size cells s).white2 := by
  have ha := aliveCells_markSeki size cells s g hg
  have hn : neutralRegion size cells (markSeki s g) = neutralRegion size cells s := by
    funext region
    simp [neutralRegion, markSeki, h]
  have hr : (markSeki s g).rules = .area := h
  have hk : (markSeki s g).komi2 = s.komi2 := rfl
  have hh : (markSeki s g).handicap = s.handicap := rfl
  simp only [score, ha, hn, hr, h, hk, hh, and_self]

/-- Under territory rules, marking a group seki never raises either score. -/
theorem seki_territory_never_raises (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (h : s.rules = .territory) (hg : ∀ p, g p = true → s.status p ≠ .dead) :
    (score size cells (markSeki s g)).black2 ≤ (score size cells s).black2 ∧
    (score size cells (markSeki s g)).white2 ≤ (score size cells s).white2 := by
  have ha := aliveCells_markSeki size cells s g hg
  have hp := prisoners_markSeki size cells s g hg
  have hr : (markSeki s g).rules = .territory := h
  have hN : ∀ r, neutralRegion size cells s r = true → neutralRegion size cells (markSeki s g) r = true := by
    intro r hr'
    simp only [neutralRegion, Bool.and_eq_true, ha, hr, h, territory_beq_territory, true_and] at hr' ⊢
    exact touchesSeki_markSeki size _ s g r hr'
  have hm := count_territory_mono (size := size) (cells := aliveCells size cells s) hN
  have hk : (markSeki s g).komi2 = s.komi2 := rfl
  simp only [score, ha, hp, hr, h, hk]
  constructor <;> omega

/--
Marking a group seki changes a point's count only if the point is empty and its region
touches the group, under either rules.
-/
theorem seki_changes_only_touching (size : Nat) (cells : Array (Option Color)) (s : Settings) (g : Point → Bool)
    (hg : ∀ p, g p = true → s.status p ≠ .dead) (p : Point)
    (h : kindAt size (aliveCells size cells (markSeki s g)) (neutralRegion size cells (markSeki s g)) p ≠
      kindAt size (aliveCells size cells s) (neutralRegion size cells s) p) :
    cell (aliveCells size cells s) (index size p) = none ∧
    (emptyRegion size (aliveCells size cells s) p).any (fun q => (neighbours size q).any fun r =>
      (cell (aliveCells size cells s) (index size r)).isSome && g r) = true := by
  rw [aliveCells_markSeki size cells s g hg] at h
  constructor
  · cases hc : cell (aliveCells size cells s) (index size p) with
    | none => rfl
    | some c => exact absurd (by simp [kindAt, hc]) h
  · -- The two rules must disagree on the region, so it touches a seki stone only `g` made seki.
    have hdiff : neutralRegion size cells (markSeki s g) (emptyRegion size (aliveCells size cells s) p) ≠
        neutralRegion size cells s (emptyRegion size (aliveCells size cells s) p) := fun e => h (kindAt_congr e)
    have ha := aliveCells_markSeki size cells s g hg
    simp only [neutralRegion, ha] at hdiff
    have hr : (markSeki s g).rules = s.rules := rfl
    rw [hr] at hdiff
    cases hrules : (s.rules == .territory) <;> simp only [hrules, Bool.true_and, Bool.false_and] at hdiff
    · exact absurd rfl hdiff
    · have hnew : touchesSeki size (aliveCells size cells s) (markSeki s g) (emptyRegion size (aliveCells size cells s) p) = true ∧
          touchesSeki size (aliveCells size cells s) s (emptyRegion size (aliveCells size cells s) p) = false := by
        cases h1 : touchesSeki size (aliveCells size cells s) s (emptyRegion size (aliveCells size cells s) p)
        · cases h2 : touchesSeki size (aliveCells size cells s) (markSeki s g) (emptyRegion size (aliveCells size cells s) p)
          · simp [h1, h2] at hdiff
          · exact ⟨rfl, rfl⟩
        · simp [h1, touchesSeki_markSeki size _ s g _ h1] at hdiff
      obtain ⟨hyes, hno⟩ := hnew
      simp only [touchesSeki, List.any_eq_true, Bool.and_eq_true, beq_iff_eq] at hyes
      obtain ⟨q, hq, r, hr', hstone, hseki⟩ := hyes
      simp only [List.any_eq_true, Bool.and_eq_true]
      refine ⟨q, hq, r, hr', hstone, ?_⟩
      by_cases hgr : g r = true
      · exact hgr
      · exfalso
        have hold : s.status r = .seki := by simpa [markSeki, hgr] using hseki
        have : touchesSeki size (aliveCells size cells s) s (emptyRegion size (aliveCells size cells s) p) = true := by
          simp only [touchesSeki, List.any_eq_true, Bool.and_eq_true, beq_iff_eq]
          exact ⟨q, hq, r, hr', hstone, hold⟩
        simp [this] at hno

/--
A seki stone is never taken off as dead, so it is never counted as a prisoner, and it stays
on the board as a living stone, whatever the rules.
-/
theorem seki_stone_counted (size : Nat) (cells : Array (Option Color)) (s : Settings) (N : List Point → Bool)
    (p : Point) (c : Color) (hp : InBounds size p) (hs : s.status p = .seki)
    (hc : cell cells (index size p) = some c) :
    p ∉ deadPoints size s ∧ kindAt size (aliveCells size cells s) N p = .stone c := by
  have hnot : p ∉ deadPoints size s := by
    simp [deadPoints, hs]
  refine ⟨hnot, ?_⟩
  have hkeep : cell (aliveCells size cells s) (index size p) = cell cells (index size p) := by
    apply cell_removePoints hp
    intro q hq
    refine ⟨mem_points (List.mem_filter.mp hq).1, ?_⟩
    rintro rfl
    exact hnot hq
  simp [kindAt, hkeep, hc]

end GobanRef.Seki
