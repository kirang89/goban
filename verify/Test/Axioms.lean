import GobanRef
import GobanRef.Group
import GobanRef.Score
import GobanRef.Seki
import GobanRef.Region
import GobanRef.Rules
import GobanRef.Capture

/-!
Prints the axioms every theorem depends on. Each must list only `propext`, `Classical.choice`
and `Quot.sound` (or none): `sorryAx` would mean an unfinished proof. `test/reference.test.mjs`
runs this file and checks the output.
-/

-- GobanRef
#print axioms GobanRef.pass_progresses
#print axioms GobanRef.rejected_preserves
#print axioms GobanRef.accepted_progresses
#print axioms GobanRef.accepted_play_is_legal
-- GobanRef.Group
#print axioms GobanRef.Group.mem_group_iff
#print axioms GobanRef.Group.group_nodup
#print axioms GobanRef.Group.hasLiberty_group_iff
#print axioms GobanRef.Group.accepted_play_spec
-- GobanRef.Score
#print axioms GobanRef.Score.count_total
#print axioms GobanRef.Score.score_count_total
#print axioms GobanRef.Score.area_scores_cover_board
#print axioms GobanRef.Score.komi_moves_white_only
-- GobanRef.Seki
#print axioms GobanRef.Seki.seki_area_unchanged
#print axioms GobanRef.Seki.seki_territory_never_raises
#print axioms GobanRef.Seki.seki_changes_only_touching
#print axioms GobanRef.Seki.seki_stone_counted
-- GobanRef.Region
#print axioms GobanRef.Region.mem_emptyRegion_iff
#print axioms GobanRef.Region.emptyRegion_nodup
#print axioms GobanRef.Region.territory_iff
#print axioms GobanRef.Region.territory_meaning
-- GobanRef.Rules
#print axioms GobanRef.Rules.area_minus_territory
#print axioms GobanRef.Rules.area_minus_territory_no_seki
#print axioms GobanRef.Rules.seki_territory_le_area
#print axioms GobanRef.Rules.living_stones_same
-- GobanRef.Capture
#print axioms GobanRef.Capture.accepted_captures
#print axioms GobanRef.Capture.accepted_keeps_mover
#print axioms GobanRef.Capture.accepted_balance
#print axioms GobanRef.Capture.accepted_all_have_liberties
#print axioms GobanRef.Capture.reachable_all_have_liberties
#print axioms GobanRef.Capture.accepted_stone
