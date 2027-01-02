Feature: Who gets into the mod view

  @screen @83/mod-signs-in
  Scenario: A moderator signs in on her phone
    Given ModMina is "Trusted" in my mod view
    And I am live
    When ModMina opens my mods' link on a phone
    And ModMina presses "Sign in with Twitch" in my mod view
    Then ModMina is told "Welcome, ModMina"
    And ModMina is told "Trusted · live now"
    When ModMina presses "Open mychannel" in my mod view
    Then ModMina is let in
    And the tabs are "Home, Chat, Viewers, Live, More"

  @screen @modview/why-not-let-in @modview/no-channels-yet
  Scenario Outline: What somebody is told who can't come in
    Given ModOtto is "Not chosen" in my mod view
    When <who> signs in with Twitch at "<address>"
    Then <who> is told "<words>"

    Examples:
      | who        | address                        | words                                     |
      | ModOtto    | showsteward.com/mods/mychannel | MyChannel hasn't given you the mod view   |
      | Kettle_Kat | showsteward.com/mods/mychannel | You're not a mod in MyChannel's chat      |
      | Kettle_Kat | showsteward.com/mods           | No channel has given you the mod view yet |

  # The relay itself decides this, so its own code (apps/relay/src/local) runs beside the Core here.
  @core @modview/off-looks-like-not-chosen
  Scenario: Nobody can find out who uses the mod view
    Given ModOtto is a moderator in my channel and in OtherStreamer's
    And ModOtto is "Not chosen" in my mod view
    And OtherStreamer has never turned on the mod view
    When ModOtto signs in to my mod view and to OtherStreamer's
    Then ModOtto gets the same answer from both

  # The relay itself decides this, so its own code (apps/relay/src/local) runs beside the Core here.
  @core @modview/signed-in-for-12-hours @modview/a-sign-in-only-works-where-it-was-made
  Scenario: A sign-in works only on its own device, and for 12 hours
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view on a phone
    When somebody uses a copy of ModMina's sign-in on another device
    Then they are turned away
    And ModMina is let in
    When 12 hours pass
    And ModMina opens my mod view on a phone
    Then ModMina has to sign in with Twitch first

  @screen @modview/home-on-a-computer @modview/tabs-on-a-phone @modview/open-in-two-places
  Scenario: The home page on a computer, in a second tab and on a phone
    Given ModMina is "Helper" in my mod view
    And I use everything a moderator can have a part in
    When ModMina opens my mod view on a computer
    Then ModMina can see only the areas a Helper has
    And ModMina's own line in "Mods here now" says "You · Helper"
    When ModMina opens my mod view in a second tab
    Then ModMina is told "Open somewhere else" in the first tab
    And ModMina can press "Use it here"
    When ModMina opens my mod view on a phone, with every tick
    Then the tabs are "Home, Chat, Viewers, Live, More"
    When ModMina has only the ticks for chat
    Then the tabs are "Home, Chat"

  @screen @83/mod-for-two-channels
  Scenario: A moderator for two channels
    Given OtherStreamer and I both gave ModMina the mod view
    And OtherStreamer's ShowSteward is closed
    When ModMina signs in with Twitch at "showsteward.com/mods"
    Then ModMina can see "MyChannel" in my mod view
    And ModMina can see "OtherStreamer" in my mod view
    When ModMina opens my mod view
    And ModMina chooses OtherStreamer for "Switch channel"
    Then ModMina is told "ShowSteward is closed on OtherStreamer's PC"

  @by-hand @to-build @modview/real-twitch-sign-in @modview/real-mod-moderates @modview/real-mixer-with-a-mod @modview/real-stream-with-a-mod
  Scenario: A real stream with a friend as my moderator
    Given I am streaming with the mixer on, a friend I made a moderator is Trusted, and another account of mine is talking in my chat
    When the friend opens my mods' link on their own phone and signs in with Twitch
    Then Twitch says ShowSteward asks for their permission, and afterwards they are on my channel's home
    When the friend deletes a message, times the account out and bans it
    Then each happens on Twitch, whose own mod log names the friend and not me
    When the friend mutes my microphone and asks to unmute it, and I press "Unmute it"
    Then the friend stopped hearing me, and hears me again
    And my own headphones never changed
    When the friend changes my title, starts a poll and suggests a raid
    Then my title and the poll are on Twitch, and the suggestion is on my dashboard

  @by-hand @to-build @modview/really-closed-overnight @modview/really-removed-on-twitch
  Scenario: Closing ShowSteward on a real moderator, and removing them on Twitch
    Given a friend who is Trusted has my mod view open on their phone
    When I quit ShowSteward, they change a wheel and save it for later, and I start ShowSteward again
    Then the wheel is changed, with their name in Activity
    When I quit ShowSteward again
    Then their Waiting page says it was made
    When I start ShowSteward and remove them as my moderator on Twitch
    Then within moments their page says they are no longer a mod there
