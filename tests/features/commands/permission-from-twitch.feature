Feature: Asking Twitch for permission

  @screen @77/permission-own-words
  Scenario: I am told what works once Twitch says yes
    Given Twitch has not let ShowSteward "Ads"
    And my channel is an Affiliate
    And I am live
    When I open the dashboard
    And I press "Advertisements"
    And I press "Allow on Twitch"
    And I press "Ask Twitch"
    And I let ShowSteward "Ads" on Twitch
    Then the page says "Done. ShowSteward can manage ads"
    And the page says "The ad timer on the dashboard is now live, and you can run or snooze an ad from it."
    And the keyboard is on "Carry on"
    When I press the key "Enter"
    Then "Done. ShowSteward can manage ads" closes

  @screen @commands/each-permission-in-its-own-words
  Scenario Outline: Each permission says what works now
    Given ShowSteward has asked Twitch for "<permission>"
    When I let ShowSteward "<permission>" on Twitch
    Then I am told "<what works>"

    Examples:
      | permission                | what works                                                                                                   |
      | Chat                      | Your chat shows in the chat panel, and replies to commands are sent as you.                                  |
      | Alerts                    | Follows, subs, gifts, cheers, Hype Trains and redemptions play their alerts from now on.                     |
      | Moderation                | The chat panel can delete messages, time out, ban and warn now, and change the chat modes.                   |
      | VIPs and moderators       | A viewer's menu in chat can make them a VIP or a moderator now, or take it away.                             |
      | AutoMod's held messages   | Messages AutoMod holds back show in your chat panel from now on, for you to allow or deny.                   |
      | Shield mode               | The Shield button in the chat panel works now, and so do shield mode's rule steps and deck buttons.          |
      | Shout-outs                | Rules that shout out a channel send Twitch's own shout-out from now on.                                      |
      | Channel rewards           | Rewards you make in ShowSteward go to Twitch now, and redemptions can be marked as done or refunded.         |
      | Raids                     | You can start a raid from the dashboard now, with the channels you follow that are live to choose from.      |
      | Stream info               | Your title, category, tags and content labels can be changed from ShowSteward now, and !marker adds markers. |
      | Clips                     | !clip and the rule step Make a clip can make clips now.                                                      |
      | Creator goals             | Goal bars that follow Twitch show your goal now, and rules can start when a goal starts, moves on or ends.   |
      | Polls and predictions     | The Polls and predictions card on the dashboard can start them now.                                          |
      | Blocked terms             | From now on Read aloud never says the words and phrases you block in chat.                                   |
      | Blocked words and AutoMod | Blocked words and AutoMod's level can be changed in Studio, under Chat filters, from now on.                 |
      | Twitch charity            | Donations to your charity campaign play the Donation alert from now on.                                      |
      | Schedule                  | Changes you make to your schedule in ShowSteward go to Twitch now.                                           |
      | Mod view                  | Your mods are listed under Mod view, and the channels you mod for can be opened from the dashboard.          |

  @screen @commands/trigger-needs-permission
  Scenario Outline: A trigger says when Twitch hasn't allowed it, until it has
    Given Twitch has not let ShowSteward "<permission>"
    And I have the rule "Water" open
    When I add the trigger "<trigger>"
    Then the page says "<why>"
    And I can press "Allow on Twitch"
    When I let ShowSteward "<permission>" on Twitch
    Then the page doesn't say "<why>"

    Examples:
      | permission    | trigger                        | why                                                                                |
      | Shout-outs    | Another channel shouts you out | ShowSteward needs Twitch's permission to hear when another channel shouts you out. |
      | Creator goals | A Twitch goal moves on         | ShowSteward needs Twitch's permission to read your creator goals.                  |

  @screen @77/vips-and-moderators-row
  Scenario: VIPs and moderators is a permission of its own, asked for from its row or the chat menu
    Given Twitch has not let ShowSteward "VIPs and moderators"
    And Kettle_Kat said "hi" in chat
    When I open the Twitch page
    And I open "permissions granted"
    Then these say:
      | what                | says                                                               |
      | VIPs and moderators | Add or remove a VIP or moderator from the chat menu                |
      | VIPs and moderators | Not asked yet                                                      |
      | Moderation          | Delete messages, time out, ban, warn, change chat modes, shout out |
    When I press "Ask now" on "VIPs and moderators"
    Then ShowSteward is asked to "Allow on Twitch", with:
      | what       | is                  |
      | Permission | VIPs and moderators |
    When I open the dashboard
    And I open the menu of Kettle_Kat's message
    And I press "Make VIP"
    Then I can press "Allow on Twitch"
    When I press the key "Escape"
    And I open the menu of Kettle_Kat's message
    And I press "Make moderator…"
    Then I can press "Allow on Twitch"

  @core @commands/ask-only-for-vips
  Scenario: I ask for that permission alone
    Given Twitch has not let ShowSteward "VIPs and moderators"
    When I ask Twitch for "VIPs and moderators"
    Then Twitch is asked for nothing new but "VIPs and moderators"

  @core @commands/allowed-before-the-change
  Scenario: I allowed both before they were two
    Given I allowed ShowSteward "Moderation" on Twitch when it included VIPs and moderators
    When ShowSteward restarts
    Then these permissions are granted:
      | permission          |
      | Moderation          |
      | VIPs and moderators |
    And I am not asked anything
