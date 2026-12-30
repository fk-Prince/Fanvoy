<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Whose words a report holds. The evidence is encrypted, so without this every report would have to be opened to find them.
        Schema::create('report_people', function (Blueprint $table) {
            $table->foreignUuid('report_id')->constrained()->cascadeOnDelete();
            // The person's id, and after their account is deleted the made-up name that replaced it.
            $table->string('person', 60)->index();
            $table->boolean('is_reporter')->default(false);
            $table->timestampTz('deleted_at', 3)->nullable()->index();
            $table->primary(['report_id', 'person']);
        });
        DB::statement("INSERT INTO report_people (report_id, person, is_reporter)
            SELECT id, reporter_id::text, true FROM reports WHERE reporter_id IS NOT NULL
            UNION SELECT id, target_id, false FROM reports WHERE target_type = 'user' AND target_id IS DISTINCT FROM reporter_id::text AND target_id NOT LIKE 'deleted-user-%'");

        Schema::table('blocks', function (Blueprint $table) {
            // The name at that moment, if the person who blocked could see it then.
            $table->string('blocked_name', 60)->nullable();
        });
        DB::statement('UPDATE blocks b SET blocked_name = u.display_name FROM users u
            WHERE u.id = b.blocked_id AND u.suspended_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM blocks r WHERE r.blocker_id = b.blocked_id AND r.blocked_id = b.blocker_id)');

        // Blocks of ids that belong to nobody. They are listed like the others, so that nobody can tell the difference.
        Schema::create('unknown_blocks', function (Blueprint $table) {
            $table->foreignUuid('blocker_id')->constrained('users')->cascadeOnDelete();
            $table->uuid('blocked_id');
            $table->timestampTz('created_at', 3);
            $table->primary(['blocker_id', 'blocked_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('unknown_blocks');
        Schema::table('blocks', fn (Blueprint $table) => $table->dropColumn('blocked_name'));
        Schema::dropIfExists('report_people');
    }
};
