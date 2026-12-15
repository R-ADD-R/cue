from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("m0_platform_web", "0030_tutor_outline"),
    ]

    operations = [
        migrations.AddField(
            model_name="personalstudyprofile",
            name="portrait_cache",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
