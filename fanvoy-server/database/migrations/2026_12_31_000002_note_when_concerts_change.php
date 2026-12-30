<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // When the fan last changed what the concert says. A moderator's answer to older reports was about the old version.
        Schema::table('concerts', fn (Blueprint $table) => $table->timestampTz('details_changed_at', 3)->nullable());
    }

    public function down(): void
    {
        Schema::table('concerts', fn (Blueprint $table) => $table->dropColumn('details_changed_at'));
    }
};
