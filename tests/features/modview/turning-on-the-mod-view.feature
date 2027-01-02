Feature: Turning on the mod view

  @core @83/off-in-new-copy @modview/nobody-chosen-nothing-sent @modview/starts-as-helper
  Scenario: The mod view starts off, and sends nothing until I choose a mod
    Given I have just installed ShowSteward
    And my moderators on Twitch are:
      | name    |
      | ModMina |
      | ModOtto |
    Then "Mod view" is off
    And the relay knows nothing of my moderators
    When I turn on "Mod view"
    Then ModMina is "Not chosen" in my mod view
    And the relay knows nothing of my moderators
    When I turn on the mod view for ModMina
    Then ModMina is "Helper" in my mod view
    And ModOtto is "Not chosen" in my mod view
    And the relay can't read "ModOtto"

  @core @modview/new-mod-appears-off @modview/list-read-by-itself
  Scenario: ShowSteward finds my new moderators: at its start, every hour and when I ask
    Given ModMina is "Helper" in my mod view
    When I make ModOtto a moderator on Twitch
    And ShowSteward restarts
    Then ModOtto is "Not chosen" in my mod view
    When I make Rookwood a moderator on Twitch
    And 1 hour passes
    Then Rookwood is "Not chosen" in my mod view
    When I make VipVera a moderator on Twitch
    And I read the list of my moderators again
    Then VipVera is "Not chosen" in my mod view
    And ModMina is "Helper" in my mod view

  @screen @modview/what-off-says @83/switched-on-mods-listed @modview/copy-the-mods-link @modview/told-list-was-read
  Scenario: Switching it on, copying the link and reading the list again
    Given my moderators on Twitch are:
      | name    |
      | ModMina |
      | ModOtto |
    When I open the Mod view page
    Then in the Studio's menu, "Mod view" is under "Safety"
    And the page says "Off. Nothing goes through the relay for the mod view until you switch it on and choose a mod."
    And the page doesn't say "ModMina"
    When I turn on "Mod view"
    Then the page has my mods' link, "showsteward.com/mods/mychannel"
    And "ModMina" is off
    And "ModOtto" is off
    When I press "Copy link"
    Then I am told "Link copied"
    And I have copied my mods' link
    When I press "Read the list again"
    Then I am told "Read again from Twitch: 2 mods"
    When Twitch can't be reached
    And I press "Read the list again"
    Then I am told "Not read again"

  @screen @83/greyed-until-relay @modview/relay-not-reachable
  Scenario: The page before ShowSteward's relay is online, and when it can't be reached
    Given ShowSteward's relay isn't online yet
    When I open the Mod view page
    Then the page says "Works once ShowSteward's relay is online."
    And "Mod view" can't be switched on: "Not available yet"
    And the page says:
      | words          |
      | Helper         |
      | Trusted        |
      | Never for mods |
    When ShowSteward's relay is online
    And I turn on "Mod view"
    And I turn on "ModMina"
    Then the page says "Relay connected"
    When the relay can't be reached
    And 1 minute passes
    Then the page says "Your mods can't reach ShowSteward"
    And I can press "Try now"

  @screen @modview/why-there-is-no-list
  Scenario Outline: Why the list of my moderators is empty or old
    Given <state>
    And "Mod view" is on
    When I open the Mod view page
    Then the page says "<words>"

    Examples:
      | state                                        | words                                                                                                    |
      | I am not signed in to Twitch                 | Sign in to Twitch on the Twitch page first                                                               |
      | Twitch has not let ShowSteward "read my mods" | Twitch hasn't let ShowSteward read your list of mods. Sign in again on the Twitch page and allow it.     |
      | Twitch hasn't answered for an hour           | Twitch can't be reached just now, so this list may be out of date. ShowSteward reads it again by itself. |
      | I have no moderators on Twitch               | Twitch lists no mods for your channel. Somebody you make a mod on Twitch appears here switched off.      |

  @core @83/kept-out-of-files @modview/what-the-relay-is-told
  Scenario: Who my moderators are stays out of files I share, and the relay can't read what they do
    Given ModMina is "Trusted" in my mod view
    And "Title and category" is off for ModMina
    When I make a set-up file and a support bundle
    Then neither file has anything of the mod view: not ModMina, her level or her ticks
    When ModMina does this in my mod view:
      | what        | with               |
      | Add a quote | I meant to do that |
    Then the relay knows that ModMina is "Custom"
    But the relay can't read "I meant to do that"
    And the relay knows nothing of what I have ticked for her

  # The relay itself decides this, so its own code (apps/relay/src/local) runs beside the Core here.
  @core @modview/what-the-relay-keeps-after-off
  Scenario: What the relay keeps once the mod view is off
    Given ModMina has used my mod view today
    When I turn off "Mod view"
    Then the relay keeps only my channel's name and how much it sent today
    When midnight UTC passes
    Then the relay keeps nothing of my channel
