Feature: Moderators help with giveaways

  @core @85/giveaway-command-from-mod
  Scenario: A moderator runs a giveaway from chat
    Given I have these giveaways:
      | name           |
      | Elden Ring key |
      | Sticker pack   |
    When ModMina says "!giveaway close" in chat
    Then ShowSteward says "@ModMina No giveaway is running." in chat
    When ModMina says "!giveaway open mug" in chat
    Then ShowSteward says '@ModMina There is no giveaway whose name starts with "mug".' in chat
    When ModMina says "!giveaway open sticker" in chat
    Then the giveaway "Sticker pack" is open
    And Activity says "Giveaway opened: Sticker pack · by ModMina (!giveaway open)"
    When I press "Cancel the giveaway"
    And ModMina says "!giveaway open" in chat
    And Kettle_Kat says "!join" in chat
    Then the giveaway "Sticker pack" is open
    When ModMina says "!giveaway close" in chat
    And ModMina says "!giveaway draw" in chat
    And the draw lands
    Then Activity has:
      | line                                                                      |
      | Drew Kettle_Kat from 1 in the draw · by ModMina (!giveaway draw)          |
      | Entries closed for Sticker pack: 1 entered · by ModMina (!giveaway close) |

  @core @viewers/giveaway-command-ignored
  Scenario Outline: When !giveaway does nothing
    Given the giveaway "Elden Ring key" is open
    And "Mods can run giveaways from chat" is <switch>
    When <who> says "!giveaway close" in chat
    Then the giveaway "Elden Ring key" is open
    And nothing is said in chat

    Examples:
      | switch | who        |
      | on     | Kettle_Kat |
      | off    | Kettle_Kat |
      | off    | ModMina    |

  @screen @viewers/giveaway-mod-view-ticks
  Scenario: Choosing what my moderators may do with giveaways
    Given I have no giveaways
    When I open the Mod view page
    Then the ready-made levels have:
      | what                                                                             | Helper | Trusted |
      | See the giveaway and who entered                                                 | Yes    | Yes     |
      | Open, close, draw, accept, draw again, cancel with refunds; start a Coins raffle | No     | Yes     |
      | Make and change saved giveaways                                                  | No     | Yes     |
    And the page says "Who entered and who won stay stored locally on your computer"
