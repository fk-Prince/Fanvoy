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
        // Until now only suspended people had a row here. Now also those with open reports or blocks, for a limited time.
        DB::statement('ALTER TABLE suspension_fingerprints DROP CONSTRAINT suspension_fingerprints_pkey');
        DB::statement('ALTER TABLE suspension_fingerprints ALTER COLUMN suspended_at DROP NOT NULL');
        Schema::table('suspension_fingerprints', function (Blueprint $table) {
            // The same person can delete several accounts, one after the other.
            $table->primary(['fingerprint', 'person']);
            $table->timestampTz('deleted_at', 3)->nullable()->index();
            // The account they made afterwards, so that a later suspension reaches it.
            $table->foreignUuid('returned_as')->nullable()->index()->constrained('users')->nullOnDelete();
        });

        // Blocks against someone who deleted the account. They count again when that person comes back.
        Schema::create('kept_blocks', function (Blueprint $table) {
            $table->foreignUuid('blocker_id')->constrained('users')->cascadeOnDelete();
            // The id that the blocker's list has always shown.
            $table->uuid('blocked_id');
            $table->string('blocked_name', 60)->nullable();
            $table->string('person', 60)->index();
            $table->timestampTz('created_at', 3);
            $table->primary(['blocker_id', 'blocked_id']);
        });

        // For a block that came back: the old id. The list keeps showing it, so that it gives no new account away.
        Schema::table('blocks', fn (Blueprint $table) => $table->uuid('shown_id')->nullable());
    }

    public function down(): void
    {
        Schema::table('blocks', fn (Blueprint $table) => $table->dropColumn('shown_id'));
        Schema::dropIfExists('kept_blocks');
        DB::table('suspension_fingerprints')->whereNull('suspended_at')->delete();
        DB::statement('DELETE FROM suspension_fingerprints a USING suspension_fingerprints b WHERE a.fingerprint = b.fingerprint AND a.person > b.person');
        DB::statement('ALTER TABLE suspension_fingerprints DROP CONSTRAINT suspension_fingerprints_pkey');
        Schema::table('suspension_fingerprints', function (Blueprint $table) {
            $table->dropConstrainedForeignId('returned_as');
            $table->dropColumn('deleted_at');
            $table->primary('fingerprint');
        });
        DB::statement('ALTER TABLE suspension_fingerprints ALTER COLUMN suspended_at SET NOT NULL');
    }
};
