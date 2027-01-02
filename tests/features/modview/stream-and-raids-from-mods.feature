Feature: Title, polls, points and raids from a moderator

  Background:
    Given I am live
    And ModMina is "Trusted" in my mod view
    And ModMina opened my mod view

  @core @83/live-title-poll-raid
  Scenario: A moderator changes my title, starts a poll, and ends it
    Given my title is "Chill evening"
    And my category is "Minecraft"
    When ModMina does this in my mod view:
      | what                | with             |
      | Change the title    | Boss night       |
      | Change the category | Just Chatting    |
      | Make a clip         |                  |
      | Add a marker        | Boss falls       |
      | Start a poll        | Which boss next? |
    Then my title is "Boss night"
    And my category is "Just Chatting"
    And on Twitch, my stream has 1 clip, and the marker "Boss falls"
    And on Twitch, "Which boss next?" is "running"
    And Activity has:
      | line                                          |
      | ModMina started the poll Which boss next?     |
      | ModMina added a stream marker: "Boss falls"   |
      | ModMina made a clip                           |
      | ModMina changed the category to Just Chatting |
      | ModMina changed the title: "Boss night"       |
    When ModMina does this in my mod view:
      | what         | with             |
      | End the poll | Which boss next? |
    Then on Twitch, "Which boss next?" is "ended"
    And Activity says "ModMina ended the poll Which boss next?"

  @core @modview/predictions-from-a-mod
  Scenario: A moderator runs two predictions, one paid out and one cancelled
    When ModMina does this in my mod view:
      | what               | with       |
      | Start a prediction | Do we win? |
    Then on Twitch, "Do we win?" is "running"
    When ModMina does this in my mod view:
      | what                | with       |
      | Lock the prediction | Do we win? |
    Then on Twitch, "Do we win?" is "locked"
    When ModMina does this in my mod view:
      | what    | with |
      | Pay out | Yes  |
    Then on Twitch, "Do we win?" is "paid out to Yes"
    When ModMina does this in my mod view:
      | what                  | with      |
      | Start a prediction    | Next one? |
      | Lock the prediction   | Next one? |
      | Cancel the prediction | Next one? |
    Then on Twitch, "Next one?" is "cancelled, and the points given back"
    And Activity has:
      | line                                                                |
      | ModMina cancelled the prediction Next one? and gave the points back |
      | ModMina locked the prediction Next one?                             |
      | ModMina started the prediction Next one?                            |
      | ModMina paid out Do we win?: Yes                                    |
      | ModMina locked the prediction Do we win?                            |
      | ModMina started the prediction Do we win?                           |

  @core @modview/suggest-a-raid @modview/raid-suggestion-refused @modview/raid-suggestion-goes-away
  Scenario: Suggesting a raid, and when a suggestion is refused or goes
    Given OtherStreamer is live, playing "Minecraft" with 212 watching
    And ModOtto is "Trusted" in my mod view
    When ModMina does this in my mod view:
      | what           | with     |
      | Suggest a raid | Rookwood |
    Then ModMina is told "That channel isn't live now."
    When ModMina does this in my mod view:
      | what           | with          |
      | Suggest a raid | OtherStreamer |
    Then the raids suggested to me are:
      | channel       | says                     | from    |
      | OtherStreamer | Minecraft · 212 watching | ModMina |
    When ModOtto does this in my mod view:
      | what           | with          |
      | Suggest a raid | OtherStreamer |
    Then ModOtto is told "OtherStreamer is suggested already."
    And the raids suggested to me are:
      | channel       | says                     | from    |
      | OtherStreamer | Minecraft · 212 watching | ModMina |
    When 16 minutes pass
    Then the raids suggested to me are:
      | channel | says | from |
    When ModMina does this in my mod view:
      | what           | with          |
      | Suggest a raid | OtherStreamer |
    And my stream ends
    And 1 minute passes
    And ModMina does this in my mod view:
      | what           | with          |
      | Suggest a raid | OtherStreamer |
    Then ModMina is told "You can suggest a raid while the stream is live."
    And the raids suggested to me are:
      | channel | says | from |
    And no raid has started

  @screen @modview/raids-from-my-mods @modview/at-most-three-raid-cards @modview/answer-a-raid-suggestion
  Scenario: Raids my moderators suggest, on my dashboard
    Given my moderators suggested these raids, one after another:
      | channel       | from    |
      | Rookwood      | ModOtto |
      | VipVera       | ModMina |
      | SubSam        | ModOtto |
      | OtherStreamer | ModMina |
    When I open the dashboard
    Then the page says "ModMina suggests a raid"
    And the page has cards for "OtherStreamer, SubSam, VipVera"
    When I open "Raid"
    Then "From your mods" lists "OtherStreamer, SubSam, VipVera, Rookwood"
    When I press "Raid" on "OtherStreamer" in "From your mods"
    And I press "Start raid"
    Then ShowSteward is asked to "Raid OtherStreamer"
    And the page has no card for "OtherStreamer"
    When I press the key "Esc"
    And I press "No thanks" on "SubSam"
    Then I am told "ModOtto has been told: not this time"
    And the page has no card for "SubSam"

  @core @83/live-games-and-rewards @modview/cannot-take-more-than-they-have
  Scenario: Giving and taking points
    Given Kettle_Kat has 100 Coins
    When ModMina does this in my mod view:
      | what        | with                              |
      | Give points | Kettle_Kat, 50, "Helped a viewer" |
    Then Kettle_Kat has 150 Coins
    And Activity says 'ModMina gave Kettle_Kat 50 Coins: "Helped a viewer"'
    When ModMina does this in my mod view:
      | what        | with                                   |
      | Take points | Kettle_Kat, 30, "Helped the wrong one" |
    Then Kettle_Kat has 120 Coins
    And Activity says 'ModMina took 30 Coins from Kettle_Kat: "Helped the wrong one"'
    When ModMina does this in my mod view:
      | what        | with                        |
      | Take points | Kettle_Kat, 500, "Too many" |
    Then ModMina is told "Kettle_Kat has 120 Coins, so no more than that can be taken."
    And Kettle_Kat has 120 Coins

  @core @modview/redemptions-from-a-mod @modview/games-settings-from-a-mod @modview/spin-a-wheel-as-a-mod
  Scenario: Games, a wheel and two redemptions
    Given viewers may bet up to 500 Coins on "Slots"
    And the wheel "Forfeits" is on
    And these are waiting in Reward requests:
      | who        | reward     | cost |
      | Kettle_Kat | Hydrate!   | 300  |
      | Rookwood   | Pick a map | 500  |
    When ModMina does this in my mod view:
      | what                      | with       |
      | Change the most for Slots | 100        |
      | Spin a wheel              | Forfeits   |
      | Mark as done              | Hydrate!   |
      | Refund                    | Pick a map |
    Then viewers may bet up to 100 Coins on "Slots"
    And the wheel "Forfeits" spins 1 time
    And on Twitch, Kettle_Kat's "Hydrate!" is "done"
    And on Twitch, Rookwood's "Pick a map" is "refunded"
    And these are waiting in Reward requests:
      | who | reward | cost |
    And Activity says "ModMina changed Slots: changed the bets"

  @screen @modview/refund-asks-first @modview/reward-made-elsewhere
  Scenario: A refund asks the moderator first, and a reward I made on Twitch can't be changed
    Given I have the channel reward "Pick a map", with:
      | what    | is     |
      | Made on | Twitch |
    And these are waiting in Reward requests:
      | who        | reward   | cost |
      | Kettle_Kat | Hydrate! | 300  |
    When ModMina opens "Channel rewards" in my mod view
    Then in my mod view, "Pick a map" says "Made outside ShowSteward: can't be changed here"
    When ModMina presses "Refund" in my mod view
    Then ModMina is told "Their 300 points go back to them. This can't be undone."
    When ModMina answers "Cancel"
    Then ShowSteward isn't asked to do anything
    And ModMina can see "Hydrate!" in my mod view
