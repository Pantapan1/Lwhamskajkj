# Демо-новелла RenPocket Studio: «Последний рейс до заката»
# Работает сразу из коробки: фоны, спрайты, выборы, переменные и 2 концовки.

define rin = Character("Рин", color="#7CE8FF")
define narrator = Character(None)

default trust = 0
default player_name = "Путник"
default saw_rooftop = False

label start:
    scene demo_bg_room with fade
    "Тёплый свет ложится на столы студии, будто город решил подарить нам ещё десять лишних минут до вечера."

    show demo_char_rin_happy as rin at center with dissolve
    rin "Ты всё-таки успел! Я уже думала, что придётся тестировать новую главу в одиночестве."
    rin "Смотри: движок запускается прямо с телефона — {b}живой предпросмотр{/b}, сейвы, ветки и экспорт в один тап."

    menu:
        "Что ответишь Рин?"
        "Звучит мощно! Покажешь, как работают выборы?":
            $ trust += 1
            show demo_char_rin_happy as rin at center
            rin "С удовольствием! Сейчас ты как раз изменил переменную {color=#22D3EE}trust{/color} — теперь она равна [trust]."
            jump rooftop_scene
        "Сначала проверим твои сомнения на крыше":
            $ trust += 2
            show demo_char_rin_think as rin at center with dissolve
            rin "Ого, сразу к финальной локации? Мне нравится такой настрой."
            jump rooftop_scene
        "Просто полюбоваться закатом":
            show demo_char_rin_think as rin at center with dissolve
            rin "Иногда пауза нужнее любого кода. Но пойдём наверх — там небо ещё красивее."
            jump rooftop_scene

label rooftop_scene:
    $ saw_rooftop = True
    scene demo_bg_rooftop with fade
    show demo_char_rin_think as rin at right with dissolve
    "На крыше ветер пахнет дождём и неоном. Внизу зажигаются первые окна вечернего города."
    rin "Кстати, [player_name], помнишь главное правило сборки новеллы на телефоне?"

    if trust >= 2:
        show demo_char_rin_happy as rin at center with dissolve
        rin "Не усложнять на старте! Собрать короткую сцену, нажать «Играть» — и сразу увидеть, работает ли эмоция."
        jump ending_bright
    elif trust == 1:
        show demo_char_rin_happy as rin at left with dissolve
        rin "Проверять каждую развилку до экспорта в APK. И держать бэкап проекта в ZIP — всегда выручает."
        jump ending_warm
    else:
        show demo_char_rin_think as rin at center with dissolve
        rin "Начинать даже с одной картинки и двух строк текста. Остальное допишем по дороге."
        jump ending_warm

label ending_bright:
    centered "{color=#22D3EE}✦ Хорошая концовка: «Искра релиза»{/color}\n\nДоверие Рин: [trust] / 2"
    "Нажми кнопку «Код» сверху, чтобы поменять реплики или добавить свои картинки из вкладки «Ассеты»."
    return

label ending_warm:
    centered "{color=#A78BFA}✦ Тёплая концовка: «Тихий закат»{/color}\n\nДоверие Рин: [trust] / 2"
    "Попробуй перепройти и выбрать второй вариант, чтобы открыть концовку «Искра релиза»!"
    return
