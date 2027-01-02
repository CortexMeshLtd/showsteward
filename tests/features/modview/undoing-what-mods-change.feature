Feature: Seeing and undoing what my moderators change

  Background:
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view
    And I have the wheel "Forfeits"

  @core @83/quote-from-mod @modview/undo-quotes-roles-and-points @modview/undo-what-a-mod-did
  Scenario: Undoing quotes, a role and points
    Given I have 11 quotes
    When ModMina does this in my mod view:
      | what           | with                          |
      | Add a quote    | I meant to do that            |
      | Change a quote | 3, "New words"                |
      | Delete a quote | 4                             |
      | Give a role    | Kettle_Kat, Regular           |
      | Give points    | Kettle_Kat, 100, "Helped out" |
    Then quote 12 is "I meant to do that"
    And Activity has:
      | line                                            |
      | ModMina gave Kettle_Kat 100 Coins: "Helped out" |
      | ModMina gave Kettle_Kat the role Regular        |
      | ModMina deleted quote #4                        |
      | ModMina changed quote #3                        |
      | ModMina added quote #12: "I meant to do that"   |
    When I undo each of these
    Then "my quotes" are as I left them
    And Kettle_Kat doesn't have the role "Regular"
    And Kettle_Kat has 0 Coins

  @core @modview/undo-wheels-games-and-rewards
  Scenario: Undoing a wheel, the games and channel rewards
    Given I have the channel rewards "Hydrate!" and "Water", for 300 points each
    And "Slots" is on
    When ModMina does this in my mod view:
      | what                      | with              |
      | Make a wheel              | Snacks            |
      | Add a choice              | Forfeits, "Dance" |
      | Change the most for Slots | 100               |
      | Pause a reward            | Hydrate!          |
      | Change a reward's price   | Water, 500        |
    Then Activity has:
      | line                                              |
      | ModMina changed the reward Water: cost 300 to 500 |
      | ModMina paused the reward Hydrate!                |
      | ModMina changed Slots: changed the bets           |
      | ModMina changed the wheel Forfeits: added "Dance" |
      | ModMina made the wheel Snacks                     |
    When I undo each of these
    Then there is no wheel "Snacks"
    And the wheel "Forfeits" is as I left it
    And "the games' settings" are as I left them
    And "the channel rewards" are as I left them

  @core @modview/undo-on-twitch @modview/add-a-blocked-word
  Scenario: Undoing my title, a blocked word, a time-out and a ban
    Given my title is "Chill evening"
    And my channel blocks 14 words and phrases
    When ModMina does this in my mod view:
      | what               | with                   |
      | Change the title   | Boss night             |
      | Add a blocked word | badword                |
      | Time out           | Kettle_Kat, 10 minutes |
      | Ban                | Rookwood               |
    Then my channel blocks "badword"
    And my channel blocks 15 words and phrases
    When I undo each of these
    Then my title is "Chill evening"
    And my channel blocks 14 words and phrases
    And Kettle_Kat isn't timed out
    And Rookwood isn't banned

  @journey @83/wheel-off-and-undo
  Scenario: Undoing a wheel she switched off
    When ModMina does this in my mod view:
      | what       | with     |
      | Switch off | Forfeits |
    Then Activity says "ModMina switched the wheel Forfeits off"
    When I undo "ModMina switched the wheel Forfeits off"
    Then the wheel "Forfeits" is on
    And Activity says "You switched Forfeits on again, as it was before ModMina's change"
    And "ModMina switched the wheel Forfeits off" says "undone"

  @core @modview/undo-refused-after-another-change @modview/undo-after-a-restart
  Scenario: Undo never throws away a later change, and doesn't outlive a restart
    Given ModOtto is "Trusted" in my mod view
    When ModMina does this in my mod view:
      | what         | with              |
      | Add a choice | Forfeits, "Dance" |
    And I change the wheel "Forfeits"
    And I undo 'ModMina changed the wheel Forfeits: added "Dance"'
    Then I am told "Forfeits has changed again since. It was changed after that. Undo would lose that too, so open the wheel to change it by hand."
    And the wheel "Forfeits" is as I left it
    When ModMina does this in my mod view:
      | what         | with             |
      | Add a choice | Forfeits, "Sing" |
    And ModOtto does this in my mod view at 20:55:
      | what         | with            |
      | Add a choice | Forfeits, "Hop" |
    And I undo 'ModMina changed the wheel Forfeits: added "Sing"'
    Then I am told "Forfeits has changed again since. ModOtto changed it at 20:55. Undo would lose that too, so open the wheel to change it by hand."
    And the wheel "Forfeits" is as ModOtto left it
    When ModMina does this in my mod view:
      | what       | with     |
      | Switch off | Forfeits |
    And ShowSteward restarts
    And I undo "ModMina switched the wheel Forfeits off"
    Then I am told "That can't be undone any more."
    And the wheel "Forfeits" is off

  @screen @modview/open-the-wheel-instead @modview/no-undo-for-a-deleted-message
  Scenario: What Activity offers beside what a moderator did
    Given Kettle_Kat said "hello" in chat
    And ModMina did this in my mod view:
      | what                | with              |
      | Delete the message  | Kettle_Kat        |
      | Turn on shield mode |                   |
      | Add a choice        | Forfeits, "Dance" |
    And I changed the wheel "Forfeits" since then
    And the dashboard is open
    Then "ModMina deleted a message from Kettle_Kat" has no "Undo"
    And I can press "Turn off" on "ModMina turned shield mode on"
    When I press "Undo" on 'ModMina changed the wheel Forfeits: added "Dance"'
    And I press "Open the wheel"
    Then "Forfeits" opens

  @core @modview/changed-by-somebody-first
  Scenario Outline: Somebody else changed it first
    Given ModMina has "<thing>" open to change
    When I change "<thing>"
    And ModMina saves her change
    Then ModMina is told "Someone else changed it first. Look at it again and make your change."
    And "<thing>" is as I left it

    Examples:
      | thing                       |
      | the wheel Forfeits          |
      | quote 12                    |
      | the games' settings         |
      | the channel reward Hydrate! |
      | my title                    |
      | the giveaway Raid night     |

  @core @modview/undo-on-another-channel
  Scenario: Undo after I signed in to another channel
    Given Kettle_Kat has 0 Coins
    When ModMina does this in my mod view:
      | what        | with                          |
      | Give points | Kettle_Kat, 100, "Helped out" |
      | Give a role | Kettle_Kat, Regular           |
      | Switch off  | Forfeits                      |
    And I sign in to Twitch as "SecondChannel"
    And I undo each of these
    Then I am told "That was changed on another channel. Sign in to that channel on Twitch to undo it."
    And the wheel "Forfeits" is on
    When I sign in to Twitch as "MyChannel"
    Then Kettle_Kat has 100 Coins
    And Kettle_Kat has the role "Regular"

  @core @modview/what-mods-see-in-activity
  Scenario: What a moderator sees of my Activity
    Given ModOtto is "Trusted" in my mod view
    When these happen:
      | what                           |
      | Kettle_Kat subscribes          |
      | ModOtto adds a quote           |
      | I run !brew on my Loupedeck    |
      | an AI assistant runs !brew     |
      | I start recording              |
      | I send myself a test alert     |
    Then Activity has a line of each
    And ModMina sees only these of them in my mod view:
      | what                  |
      | Kettle_Kat subscribes |
      | ModOtto adds a quote  |
