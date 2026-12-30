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
        // `added_by` is emptied when the fan deletes the account, and a confirmed concert then looks like one of Fanvoy's own.
        Schema::table('concerts', fn (Blueprint $table) => $table->boolean('from_fan')->default(false));
        DB::statement('UPDATE concerts SET from_fan = true WHERE added_by IS NOT NULL OR NOT checked');
    }

    public function down(): void
    {
        Schema::table('concerts', fn (Blueprint $table) => $table->dropColumn('from_fan'));
    }
};
