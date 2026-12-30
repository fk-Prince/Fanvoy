<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Age limits now come in steps, see `age_limits` in config/fanvoy.php. Older plans get the nearest steps outside their
     * limits, so nobody who fitted before stops fitting. The steps are written out here, because the config can change.
     */
    public function up(): void
    {
        DB::statement('UPDATE plans SET
            age_min = CASE WHEN age_min < 25 THEN 18 ELSE LEAST(age_min / 5 * 5, 95) END,
            age_max = CASE WHEN age_max < 25 THEN 24 ELSE LEAST(age_max / 5 * 5 + 4, 99) END');
        // One step alone covers fewer than ten ages: one more upwards, or downwards at the very end.
        DB::statement('UPDATE plans SET
            age_min = CASE WHEN age_max = 99 THEN 90 ELSE age_min END,
            age_max = CASE WHEN age_max = 99 THEN 99 ELSE age_max + 5 END
            WHERE age_max - age_min + 1 < 10');
    }

    /** The narrower limits are not kept. */
    public function down(): void {}
};
