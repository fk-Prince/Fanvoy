<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // After an answer under 18. Only until when, never the date that was given.
            $table->timestampTz('profile_refused_until')->nullable();
        });
        Schema::table('identity_checks', function (Blueprint $table) {
            // The date on the account when the check began. Removed once the check is decided.
            $table->date('birth_date')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('identity_checks', fn (Blueprint $table) => $table->dropColumn('birth_date'));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('profile_refused_until'));
    }
};
