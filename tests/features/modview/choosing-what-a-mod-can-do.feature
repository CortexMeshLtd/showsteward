Feature: Choosing what each moderator can do

  @core @modview/what-each-level-has
  Scenario: What a Helper and a Trusted mod can do
    Given ModMina is "Helper" in my mod view
    And ModOtto is "Trusted" in my mod view
    And I use everything a moderator can have a part in
    When ModMina opens my mod view
    And ModOtto opens my mod view
    Then these moderators can do this:
      | what                                                                             | ModMina | ModOtto |
      | Watch chat, with viewer cards                                                    | yes     | yes     |
      | Moderate: delete, time out, ban, warn                                            | yes     | yes     |
      | Shout-outs                                                                       | yes     | yes     |
      | Shield mode on or off                                                            | yes     | yes     |
      | Permit a link; see what the filters caught                                       | yes     | yes     |
      | Look anyone up, with their history                                               | yes     | yes     |
      | Add quotes                                                                       | yes     | yes     |
      | Spin wheels                                                                      | yes     | yes     |
      | Mark redemptions done, or refund                                                 | yes     | yes     |
      | Clips and markers                                                                | yes     | yes     |
      | Suggest a raid (you start it)                                                    | yes     | yes     |
      | Alert queue: pause, skip, replay                                                 | yes     | yes     |
      | Counters                                                                         | yes     | yes     |
      | Read aloud: skip now, pause                                                      | yes     | yes     |
      | Activity, with Replay                                                            | yes     | yes     |
      | See the giveaway and who entered                                                 | yes     | yes     |
      | Open, close, draw, accept, draw again, cancel with refunds; start a Coins raffle | no      | yes     |
      | Make and change saved giveaways                                                  | no      | yes     |
      | Add notes of their own                                                           | no      | yes     |
      | Change blocked words                                                             | no      | yes     |
      | Give and take your roles                                                         | no      | yes     |
      | Change and delete quotes                                                         | no      | yes     |
      | Make and change wheels                                                           | no      | yes     |
      | Change games' settings                                                           | no      | yes     |
      | Add or take away points                                                          | no      | yes     |
      | Make, change and pause rewards                                                   | no      | yes     |
      | Title and category                                                               | no      | yes     |
      | Polls and predictions: start, end, settle                                        | no      | yes     |
      | Music: play, skip, volume                                                        | no      | yes     |
      | Mixer: volumes and mutes                                                         | no      | yes     |
      | Running order: Back and Next                                                     | no      | yes     |
      | Deck buttons you let mods press                                                  | no      | yes     |
      | See your notes on viewers                                                        | no      | no      |

  @core @modview/a-tick-saves-at-once @modview/refused-however-it-is-sent @modview/kept-after-a-restart
  Scenario: A tick counts at once, can't be got round, and is kept after a restart
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view
    And my title is "Chill evening"
    When I turn off "Title and category" for ModMina
    Then ModMina can't see "Title and category" in my mod view
    But ModMina can see "Polls and predictions" in my mod view
    When something on ModMina's computer sends this anyway:
      | what             | with       |
      | Change the title | Boss night |
    Then ModMina is told:
      | words                                               |
      | The streamer hasn't given you "Title and category". |
    And my title is "Chill evening"
    When ShowSteward restarts
    Then "Mod view" is on
    And "Title and category" is off for ModMina
    But "Polls and predictions" is on for ModMina

  @screen @83/levels-and-adjust @modview/trusted-asks-about-panic @modview/panic-asked-only-once
  Scenario: Choosing ModMina's level, which asks about the panic button once
    Given ModMina is "Helper" in my mod view
    And ModMina has never been allowed to press the panic button
    And I am on the Mod view page
    Then I can choose these for "ModMina's level":
      | choice  |
      | Helper  |
      | Trusted |
      | Custom  |
    When I choose "Trusted" for "ModMina's level"
    Then I am asked "Let ModMina press the panic button?"
    When I answer "Cancel"
    Then "ModMina's level" is set to "Helper"
    When I choose "Trusted" for "ModMina's level"
    And I answer "Let them"
    Then "ModMina's level" is set to "Trusted"
    When I choose "Helper" for "ModMina's level"
    And I choose "Trusted" for "ModMina's level"
    Then I am not asked anything
    And "ModMina's level" is set to "Trusted"

  @screen @modview/a-tick-makes-it-custom @modview/how-a-custom-level-reads @modview/never-for-mods
  Scenario: Adjusting ticks, how the list says it, and what has no tick at all
    Given ModMina is "Trusted" in my mod view
    And I am on the Mod view page
    When I turn off "Title and category" for ModMina
    Then "ModMina's level" is set to "Custom"
    When I turn on "Title and category" for ModMina
    Then "ModMina's level" is set to "Trusted"
    When I turn off "Panic button" for ModMina
    Then "ModMina" says "Trusted, without the panic button"
    When I choose "Helper" for "ModMina's level"
    And I turn on "Make and change wheels" for ModMina
    Then "ModMina" says "Helper, plus changing wheels"
    And "Never for mods" lists running a program, web requests, Home Assistant actions, my sign-ins, OBS and ads, none of which has a tick

  @screen @83/level-changed-at-once
  Scenario: A moderator's open page follows her level
    Given ModMina is "Trusted" in my mod view
    And "Mods can press this" is on for "Skip this alert"
    And ModMina opened my mod view
    When I make ModMina "Helper" in my mod view
    Then ModMina can't see "Deck buttons" in my mod view
    And ModMina's own line in "Mods here now" says "Helper"
    When I make ModMina "Trusted" in my mod view
    Then ModMina can see "Deck buttons" in my mod view
    And ModMina's own line in "Mods here now" says "Trusted"

  @core @83/off-is-not-shown @modview/feature-put-back @modview/hidden-area-refused @modview/panic-always-there
  Scenario: Taking Wheels out of my menu, and putting it back, for each of the devices a moderator has open
    Given ModMina is "Trusted" in my mod view
    And I have the wheel "Forfeits"
    And ModMina opened my mod view on a computer
    And ModMina opened my mod view on a phone
    When I turn off "Wheels" in "Add features"
    Then ModMina can't see "Wheels" in my mod view
    And "Make and change wheels" is on for ModMina
    When something on ModMina's computer sends this anyway:
      | what         | with     |
      | Spin a wheel | Forfeits |
    Then the wheel "Forfeits" doesn't spin
    And ModMina is told:
      | words                                        |
      | The streamer hasn't given you "Spin wheels". |
    When I turn on "Wheels" in "Add features"
    Then ModMina can see "Wheels" in my mod view
    When I turn off "everything" in "Add features"
    Then ModMina can see "Panic button" in my mod view

  @core @modview/what-hides-an-area
  Scenario Outline: What else leaves an area out
    Given ModMina is "Trusted" in my mod view
    And <before>
    When ModMina opens my mod view
    Then ModMina can see "<what>" in my mod view
    When <what is off>
    Then ModMina can't see "<what>" in my mod view
    When ModMina opens my mod view
    Then ModMina can't see "<what>" in my mod view

    Examples:
      | before                                            | what is off                                            | what          |
      | "Links" is on                                     | I turn off "Links"                                     | Permit a link |
      | "Slots" is on                                     | I turn off "Slots"                                     | Games         |
      | I have the counter "Deaths"                       | I delete the counter "Deaths"                          | Counters      |
      | the mixer is on                                   | I turn off the mixer                                   | Mixer         |
      | I have the show "Friday"                          | I delete the show "Friday"                             | Running order |
      | "Mods can press this" is on for "Skip this alert" | I turn off "Mods can press this" for "Skip this alert" | Deck buttons  |
